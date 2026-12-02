import { createService } from '../src/service.mjs';

const service = createService();
const bodyLimit = 768 * 1024;

function badBody(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function readBody(req) {
  if (req.method !== 'POST') return undefined;
  if (Number(req.headers['content-length']) > bodyLimit) throw badBody('The request is too large.', 413);
  let raw = req.body;
  if (raw === undefined) {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of req) {
      bytes += Buffer.byteLength(chunk);
      if (bytes > bodyLimit) throw badBody('The request is too large.', 413);
      chunks.push(Buffer.from(chunk));
    }
    raw = Buffer.concat(chunks).toString('utf8');
  } else if (Buffer.isBuffer(raw)) raw = raw.toString('utf8');
  if (typeof raw !== 'string') {
    if (Buffer.byteLength(JSON.stringify(raw)) > bodyLimit) throw badBody('The request is too large.', 413);
    return raw;
  }
  if (Buffer.byteLength(raw) > bodyLimit) throw badBody('The request is too large.', 413);
  try { return JSON.parse(raw); } catch { throw badBody('Send valid JSON.', 400); }
}

export default async function handler(req, res) {
  try {
    const result = await service.handle({ method: req.method, headers: req.headers, body: await readBody(req),
      secure: Boolean(req.socket?.encrypted) || (process.env.VERCEL === '1' && req.headers['x-forwarded-proto'] === 'https') });
    res.writeHead(result.status, result.headers);
    res.end(JSON.stringify(result.data));
  } catch (error) {
    res.writeHead(error.status || 500, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: error.status ? error.message : 'The request could not be read.' }));
  }
}
