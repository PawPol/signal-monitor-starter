// SQLite and Neon use the same tables and parameterized queries. A request's changes
// and its activity entry commit together. A repeated request never applies twice.
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

function schema(neon) {
  const sequence = neon ? 'BIGSERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
  return [
    `CREATE TABLE IF NOT EXISTS sprint_members (
       track TEXT NOT NULL, room TEXT NOT NULL, alias_key TEXT NOT NULL, alias TEXT NOT NULL,
       password_hash TEXT NOT NULL, state TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
       last_request TEXT NOT NULL DEFAULT '', PRIMARY KEY(track,room,alias_key))`,
    `CREATE TABLE IF NOT EXISTS sprint_sessions (
       token_hash TEXT PRIMARY KEY, track TEXT NOT NULL, room TEXT NOT NULL,
       alias_key TEXT NOT NULL, expires_at BIGINT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS sprint_receipts (
       track TEXT NOT NULL, room TEXT NOT NULL, alias_key TEXT NOT NULL, request_key TEXT NOT NULL,
       fingerprint TEXT NOT NULL, PRIMARY KEY(track,room,alias_key,request_key))`,
    `CREATE TABLE IF NOT EXISTS sprint_activity (
       id ${sequence}, track TEXT NOT NULL, room TEXT NOT NULL, alias_key TEXT NOT NULL,
       alias TEXT NOT NULL, request_key TEXT NOT NULL, action TEXT NOT NULL, at TEXT NOT NULL,
       UNIQUE(track,room,alias_key,request_key))`,
    `CREATE TABLE IF NOT EXISTS sprint_room_picks (
       track TEXT NOT NULL, room TEXT NOT NULL, value TEXT NOT NULL, alias TEXT NOT NULL, at TEXT NOT NULL,
       PRIMARY KEY(track,room))`,
    'CREATE INDEX IF NOT EXISTS sprint_activity_room ON sprint_activity(track,room,id)',
  ].map(sql => [sql, []]);
}

async function sqliteBackend(filename) {
  // Loaded only on a local machine. Vercel functions must never create a local database.
  const { DatabaseSync } = await import('node:sqlite');
  if (filename !== ':memory:') await mkdir(dirname(resolve(filename)), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL');
  function query(sql, args) {
    const values = [];
    const local = sql.replace(/\$(\d+)/g, (_token, index) => {
      values.push(args[Number(index) - 1]);
      return '?';
    });
    return db.prepare(local).all(...values);
  }
  return {
    one: query,
    batch(statements) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = statements.map(([sql, args]) => query(sql, args));
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close() { db.close(); },
  };
}

async function neonBackend(url) {
  const { neon } = await import('@neondatabase/serverless');
  const sql = neon(url);
  return {
    one: (statement, params) => sql.query(statement, params, { fetchOptions: { signal: AbortSignal.timeout(12000) } }),
    batch: statements => sql.transaction(statements.map(([statement, params]) => sql.query(statement, params)),
      { fetchOptions: { signal: AbortSignal.timeout(12000) } }),
    close() {},
  };
}

export async function connectStorage({ track, filename, databaseUrl, backend }) {
  const db = backend ?? (databaseUrl ? await neonBackend(databaseUrl) : await sqliteBackend(filename));
  const setup = schema(Boolean(databaseUrl));
  // Multiple cold functions can reach a new Postgres database at the same time.
  // Serialize schema creation across both starters, then release at transaction end.
  if (databaseUrl) setup.unshift(['SELECT pg_advisory_xact_lock(1414678321)', []]);
  try { await db.batch(setup); } catch (error) { db.close(); throw error; }
  const memberKeys = member => [track, member.room, member.alias_key];
  return {
    close: () => db.close(),
    async register({ room, key, alias, hash, state }) {
      const result = await db.one(`INSERT INTO sprint_members(track,room,alias_key,alias,password_hash,state)
        VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT(track,room,alias_key) DO NOTHING RETURNING alias`,
      [track, room, key, alias, hash, JSON.stringify(state)]);
      return result.length > 0;
    },
    async password(room, key) {
      const [row] = await db.one('SELECT password_hash FROM sprint_members WHERE track=$1 AND room=$2 AND alias_key=$3',
        [track, room, key]);
      return row?.password_hash;
    },
    async session(room, key, tokenHash, expiry, now) {
      await db.batch([
        ['DELETE FROM sprint_sessions WHERE track=$1 AND expires_at<=$2', [track, now]],
        ['INSERT INTO sprint_sessions(token_hash,track,room,alias_key,expires_at) VALUES ($1,$2,$3,$4,$5)',
          [tokenHash, track, room, key, expiry]],
      ]);
    },
    async member(tokenHash, now) {
      const [row] = await db.one(`SELECT m.room,m.alias_key,m.alias,m.state,m.revision FROM sprint_members m
        JOIN sprint_sessions s ON m.track=s.track AND m.room=s.room AND m.alias_key=s.alias_key
        WHERE s.token_hash=$1 AND s.track=$2 AND s.expires_at>$3`, [tokenHash, track, now]);
      return row;
    },
    async logout(tokenHash) {
      await db.one('DELETE FROM sprint_sessions WHERE token_hash=$1 AND track=$2', [tokenHash, track]);
    },
    async roomPick(room) {
      const [row] = await db.one('SELECT value,alias,at FROM sprint_room_picks WHERE track=$1 AND room=$2', [track, room]);
      return row ?? null;
    },
    async activity(room) {
      const rows = await db.one(`SELECT id,alias,action,at FROM sprint_activity
        WHERE track=$1 AND room=$2 ORDER BY id DESC LIMIT 60`, [track, room]);
      return rows.reverse().map(row => ({ ...row, id: String(row.id) }));
    },
    async receipt(member, key) {
      const [row] = await db.one(`SELECT fingerprint FROM sprint_receipts WHERE track=$1 AND room=$2
        AND alias_key=$3 AND request_key=$4`, [...memberKeys(member), key]);
      return row?.fingerprint;
    },
    async commit(member, state, key, fingerprint, action, at, roomPick) {
      const keys = memberKeys(member);
      const revision = Number(member.revision);
      const attempt = randomUUID();
      const changes = [[`UPDATE sprint_members SET state=$6, revision=revision+1, last_request=$7
        WHERE track=$1 AND room=$2 AND alias_key=$3 AND revision=$5 AND NOT EXISTS
        (SELECT 1 FROM sprint_receipts WHERE track=$1 AND room=$2 AND alias_key=$3 AND request_key=$4)
        RETURNING revision`, [...keys, key, revision, JSON.stringify(state), attempt]],
      [`INSERT INTO sprint_receipts(track,room,alias_key,request_key,fingerprint)
        SELECT track,room,alias_key,$4,$5 FROM sprint_members
        WHERE track=$1 AND room=$2 AND alias_key=$3 AND last_request=$7 AND revision=$6
        ON CONFLICT(track,room,alias_key,request_key) DO NOTHING`, [...keys, key, fingerprint, revision+1, attempt]]];
      if (action) changes.push([`INSERT INTO sprint_activity(track,room,alias_key,alias,request_key,action,at)
        SELECT track,room,alias_key,alias,$4,$5,$6 FROM sprint_members
        WHERE track=$1 AND room=$2 AND alias_key=$3 AND last_request=$8 AND revision=$7
        ON CONFLICT(track,room,alias_key,request_key) DO NOTHING`, [...keys, key, action, at, revision+1, attempt]]);
      if (roomPick !== undefined) changes.push([`INSERT INTO sprint_room_picks(track,room,value,alias,at)
        SELECT track,room,$4,alias,$5 FROM sprint_members
        WHERE track=$1 AND room=$2 AND alias_key=$3 AND last_request=$6 AND revision=$7
        ON CONFLICT(track,room) DO UPDATE SET value=excluded.value,alias=excluded.alias,at=excluded.at`,
      [...keys, roomPick, at, attempt, revision+1]]);
      const result = await db.batch(changes);
      return result[0].length > 0;
    },
  };
}
