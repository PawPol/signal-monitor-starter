// The HTTP layer calls this service for both the local server and the Vercel function.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { connectStorage } from './storage.mjs';
import { roomOptions } from './room.mjs';
import * as app from './track.mjs';
import { applyStudent, studentView } from './student-feature.mjs';

const deriveKey = promisify(scrypt);
const week = 7 * 24 * 60 * 60 * 1000;
const digest = input => createHash('sha256').update(input).digest('hex');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

class InputError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function reject(status, message) { throw new InputError(status, message); }

function accountFields(body) {
  if (typeof body.alias !== 'string' || !/^[a-zA-Z0-9_-]{2,24}$/.test(body.alias)) {
    reject(400, 'Use a 2–24 character alias with letters, numbers, hyphens or underscores.');
  }
  if (typeof body.room !== 'string' || !/^[a-zA-Z0-9-]{4,32}$/.test(body.room)) {
    reject(400, 'Use a 4–32 character room code with letters, numbers or hyphens.');
  }
  if (typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 128) {
    reject(400, 'Choose a classroom-only password of 8–128 characters.');
  }
  return { alias: body.alias, key: body.alias.toLowerCase(), room: body.room.toUpperCase() };
}

async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const key = await deriveKey(password, salt, 32);
  return salt + ':' + key.toString('hex');
}
async function validPassword(password, stored) {
  const [salt, expected] = (stored ?? '00000000000000000000000000000000:' + '00'.repeat(32)).split(':');
  const actual = (await hashPassword(password, salt)).split(':')[1];
  return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(actual, 'hex')) && Boolean(stored);
}

function validateAction(body) {
  if (typeof body.action !== 'string' || !/^[\w.-]{1,64}$/.test(body.action)) reject(400, 'Choose a valid action.');
  if (!object(body.input ?? {})) reject(400, 'Send a JSON object for the action input.');
}

async function prepare(action, input) {
  if (action.startsWith('student.') || !app.prepare) return input;
  try { return await app.prepare(action, input); }
  catch (error) { reject(400, error.message || 'Check the input and try again.'); }
}

function apply(state, action, input) {
  try {
    const result = action.startsWith('student.') ? applyStudent(state, action, input) : app.apply(state, action, input);
    return typeof result?.activity === 'string' ? result.activity.slice(0, 140) : '';
  } catch (error) {
    reject(400, error.message || 'Check the action and try again.');
  }
}

function toView(state) { return { ...app.view(state), student: studentView(state) }; }

async function demo(mode, body) {
  const state = body.state ?? app.initialState();
  if (!object(state)) reject(400, 'Restart the private demo.');
  try {
    if (body.action === 'room.pick') reject(400, 'Shared choices require a classroom account.');
    if (body.action !== undefined) {
      validateAction(body);
      const input = await prepare(body.action, body.input ?? {});
      apply(state, body.action, input);
    }
    return { mode: mode === 'preview' ? 'preview' : 'demo', user: { alias: 'Demo', room: 'private preview' },
      view: toView(state), demoState: state, activity: [] };
  } catch (error) {
    if (error instanceof InputError) throw error;
    reject(400, 'This practice session could not be restored. Start a fresh demo.');
  }
}

export function createService(options = {}) {
  const env = options.env ?? process.env;
  const track = app.trackId;
  const hosted = env.VERCEL === '1';
  const mode = env.DATABASE_URL ? 'connected' : hosted ? 'preview' : 'local';
  const cookieName = 'sprint_' + track;
  const clock = options.clock ?? Date.now;
  let storage;
  function getStorage() {
    if (!storage) {
      storage = connectStorage({ track, filename: env.CLASSROOM_DB || '.classroom/data.sqlite',
        databaseUrl: env.DATABASE_URL, backend: options.backend }).catch(error => {
        storage = undefined;
        throw error;
      });
    }
    return storage;
  }
  function cookie(token, seconds, secure) {
    return cookieName + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + seconds + (secure ? '; Secure' : '');
  }
  function sessionToken(headers) {
    const match = (headers.cookie || '').split(/;\s*/).find(entry => entry.startsWith(cookieName + '='));
    const token = match?.slice(cookieName.length + 1);
    return typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token) ? digest(token) : null;
  }
  async function snapshot(db, member) {
    if (!member) return { mode, user: null };
    const [activity, roomPick] = await Promise.all([db.activity(member.room), db.roomPick(member.room)]);
    return { mode, user: { alias: member.alias, room: member.room },
      view: toView(JSON.parse(member.state)), activity, roomPick, roomOptions };
  }
  async function run(method, headers, body, secure, resultHeaders) {
    if (!['GET', 'POST'].includes(method)) {
      resultHeaders.Allow = 'GET, POST';
      reject(405, 'Use GET or POST.');
    }
    if (method === 'POST') {
      if (!String(headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
        reject(415, 'Send application/json.');
      }
      if (headers.origin) {
        let origin;
        try { origin = new URL(headers.origin); } catch { reject(403, 'The request origin is invalid.'); }
        if (origin.host !== headers.host || !['http:', 'https:'].includes(origin.protocol)) {
          reject(403, 'Open the app on this site before saving.');
        }
      }
      if (!object(body)) reject(400, 'Send a JSON object.');
      if (body.op === 'demo') return demo(mode, body);
      if (body.op === 'logout') {
        resultHeaders['Set-Cookie'] = cookie('', 0, secure);
        const hash = sessionToken(headers);
        if (mode !== 'preview' && hash) await (await getStorage()).logout(hash);
        return { mode, user: null };
      }
    }
    if (mode === 'preview') {
      if (method === 'GET') return { mode, user: null };
      reject(503, 'Shared accounts need a connected database. You can still try the private preview.');
    }
    const tokenHash = sessionToken(headers);
    if (method === 'GET' && !tokenHash) return { mode, user: null };
    const db = await getStorage();
    if (method === 'POST' && ['register', 'login'].includes(body.op)) {
      const user = accountFields(body);
      if (body.op === 'register') {
        const ok = await db.register({ ...user, hash: await hashPassword(body.password), state: app.initialState() });
        if (!ok) reject(409, 'That alias is already in this room. Sign in or choose another.');
      } else {
        if (!await validPassword(body.password, await db.password(user.room, user.key))) {
          reject(401, 'Check the room, alias and password.');
        }
      }
      const token = randomBytes(32).toString('base64url');
      const hash = digest(token);
      await db.session(user.room, user.key, hash, clock() + week, clock());
      resultHeaders['Set-Cookie'] = cookie(token, week / 1000, secure);
      return snapshot(db, await db.member(hash, clock()));
    }
    let member = tokenHash && await db.member(tokenHash, clock());
    if (method === 'GET') return snapshot(db, member);
    if (!member) reject(401, 'Sign in again to save this change.');
    if (body.op !== 'act') reject(400, 'Unknown classroom operation.');
    validateAction(body);
    if (typeof body.requestId !== 'string' || !/^[a-zA-Z0-9_-]{8,100}$/.test(body.requestId)) {
      reject(400, 'Supply a request ID for this action.');
    }
    const input = body.input ?? {};
    const fingerprint = digest(JSON.stringify([body.action, input]));
    let prepared;
    let hasPrepared = false;
    for (let attempt = 0; attempt < 12; attempt++) {
      if (!member) reject(401, 'Sign in again to save this change.');
      const receipt = await db.receipt(member, body.requestId);
      if (receipt) {
        if (receipt !== fingerprint) reject(409, 'That request ID was already used for a different action.');
        return snapshot(db, await db.member(tokenHash, clock()));
      }
      const groupUpdate = body.action === 'room.pick';
      if (groupUpdate && !roomOptions.includes(input.value)) reject(400, 'Choose a listed classroom option.');
      if (!hasPrepared) {
        prepared = groupUpdate ? input : await prepare(body.action, input);
        hasPrepared = true;
      }
      const state = JSON.parse(member.state);
      const activity = groupUpdate ? 'Updated the shared room choice' : apply(state, body.action, prepared);
      const saved = await db.commit(member, state, body.requestId, fingerprint, activity, new Date(clock()).toISOString(),
        groupUpdate ? input.value : undefined);
      member = await db.member(tokenHash, clock());
      if (saved) return snapshot(db, member);
    }
    reject(409, 'Another save is finishing. Retry this action with the same request ID.');
  }
  return {
    async handle({ method, headers = {}, body, secure = false }) {
      const responseHeaders = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff' };
      try {
        const data = await run(method, headers, body, secure, responseHeaders);
        return { status: 200, headers: responseHeaders, data };
      } catch (error) {
        return { status: error instanceof InputError ? error.status : 503, headers: responseHeaders,
          data: { error: error instanceof InputError ? error.message : 'Storage is unavailable. Check the database connection and try again.' } };
      }
    },
    async close() { if (storage) (await storage).close(); },
  };
}
