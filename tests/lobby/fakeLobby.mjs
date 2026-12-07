/**
 * 測試用大廳：照 game-lobby 的 API 合約（/api/session、/api/auth/*、/api/ticket、/.well-known/jwks.json）
 * 簽發 ES256 票證，登入頁與 SDK 直接用 game-lobby 的 public/ 檔案。只給本機實測用，不是正式大廳。
 *
 *   node tests/lobby/fakeLobby.mjs --public <game-lobby>/public --db <sqlite 檔> [--port 8800] [--reset]
 */
import { createHash, generateKeyPairSync, randomBytes, randomUUID, scryptSync, sign, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: { public: { type: 'string' }, db: { type: 'string' }, port: { type: 'string', default: '8800' }, reset: { type: 'boolean', default: false } },
});
if (!args.public || !args.db) {
  console.error('用法：node tests/lobby/fakeLobby.mjs --public <game-lobby/public> --db <sqlite 檔> [--port 8800]');
  process.exit(2);
}

const PORT = Number(args.port);
const ORIGIN = `http://localhost:${PORT}`;
const PUBLIC_DIR = resolve(args.public);
const COOKIE = 'yc_game_session';
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const TICKET_TTL_SECONDS = 5 * 60;
const GAME_IDS = new Set(['cycling-strategy', 'reversi']);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp' };

mkdirSync(dirname(resolve(args.db)), { recursive: true });
if (args.reset) rmSync(args.db, { force: true });
const db = new DatabaseSync(args.db);
db.exec(`
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
`);

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const KID = randomBytes(9).toString('base64url');
const JWKS = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'ES256', use: 'sig' }] };

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

function hashPassword(password) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64url')}$${scryptSync(password, salt, 32).toString('base64url')}`;
}

function passwordMatches(password, stored) {
  const [, salt, hash] = stored.split('$');
  const expected = Buffer.from(hash, 'base64url');
  const actual = scryptSync(password, Buffer.from(salt, 'base64url'), expected.length);
  return timingSafeEqual(actual, expected);
}

function signTicket(payload) {
  const body = `${b64({ alg: 'ES256', typ: 'JWT', kid: KID })}.${b64(payload)}`;
  const signature = sign('sha256', Buffer.from(body), { key: privateKey, dsaEncoding: 'ieee-p1363' });
  return `${body}.${signature.toString('base64url')}`;
}

function createSession(userId) {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(sha256(token), userId, now, now + SESSION_TTL_SECONDS * 1000);
  return token;
}

function userFor(token) {
  if (!token) return null;
  const row = db.prepare('SELECT u.id, u.email, u.name, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?')
    .get(sha256(token));
  return row && row.expires_at > Date.now() ? row : null;
}

const isLocal = (origin) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin ?? '');

function cors(origin) {
  if (!isLocal(origin) || origin === ORIGIN) return {};
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' };
}

const cookie = (token, maxAge) => `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

function readCookie(header) {
  for (const part of (header ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === COOKIE) return rest.join('=');
  }
  return null;
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

const publicUser = (row) => ({ id: row.id, email: row.email, name: row.name });

async function api(req, res, url) {
  const headers = cors(req.headers.origin);
  if (req.method === 'OPTIONS') return send(res, 204, {}, headers);
  if (req.method === 'POST' && req.headers.origin && req.headers.origin !== ORIGIN && !isLocal(req.headers.origin)) {
    return send(res, 403, { error: '不允許的來源。' });
  }
  const token = readCookie(req.headers.cookie);
  switch (`${req.method} ${url.pathname}`) {
    case 'GET /api/session': {
      const user = userFor(token);
      return send(res, 200, user ? { user: publicUser(user), recentPlays: [], expiresAt: user.expires_at } : { user: null }, headers);
    }
    case 'POST /api/auth/register': {
      const body = await readBody(req);
      const email = String(body?.email ?? '').trim().toLowerCase();
      const name = String(body?.name ?? '').trim();
      const password = String(body?.password ?? '');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, 400, { error: '請輸入有效的電子郵件。' }, headers);
      if (!name || [...name].length > 20) return send(res, 400, { error: '暱稱需為 1–20 個字。' }, headers);
      if (password.length < 8) return send(res, 400, { error: '密碼長度需為 8–128 個字元。' }, headers);
      if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) return send(res, 409, { error: '這個電子郵件已經註冊，請直接登入。' }, headers);
      const user = { id: randomUUID(), email, name };
      db.prepare('INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)').run(user.id, email, name, hashPassword(password), Date.now());
      return send(res, 200, { user }, { ...headers, 'Set-Cookie': cookie(createSession(user.id), SESSION_TTL_SECONDS) });
    }
    case 'POST /api/auth/login': {
      const body = await readBody(req);
      const row = db.prepare('SELECT id, email, name, password_hash FROM users WHERE email = ?').get(String(body?.email ?? '').trim().toLowerCase());
      if (!row || !passwordMatches(String(body?.password ?? ''), row.password_hash)) return send(res, 401, { error: '電子郵件或密碼不正確。' }, headers);
      return send(res, 200, { user: publicUser(row) }, { ...headers, 'Set-Cookie': cookie(createSession(row.id), SESSION_TTL_SECONDS) });
    }
    case 'POST /api/auth/logout':
      if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
      return send(res, 200, { ok: true }, { ...headers, 'Set-Cookie': cookie('', 0) });
    case 'GET /api/ticket': {
      const aud = url.searchParams.get('aud');
      if (!GAME_IDS.has(aud)) return send(res, 400, { error: '未知的遊戲。' }, headers);
      const user = userFor(token);
      if (!user) return send(res, 401, { error: '請先登入。' }, headers);
      const now = Math.floor(Date.now() / 1000);
      const ticket = signTicket({ iss: ORIGIN, sub: user.id, aud, name: user.name, email: user.email, iat: now, exp: now + TICKET_TTL_SECONDS });
      return send(res, 200, { ticket, expiresIn: TICKET_TTL_SECONDS }, headers);
    }
    default:
      return send(res, 404, { error: '找不到這個 API。' }, headers);
  }
}

async function asset(res, url) {
  const path = normalize(join(PUBLIC_DIR, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
  if (!path.startsWith(PUBLIC_DIR)) return send(res, 404, { error: 'not found' });
  try {
    const body = await readFile(path);
    const headers = { 'Content-Type': MIME[extname(path)] ?? 'application/octet-stream' };
    if (url.pathname.startsWith('/sdk/')) headers['Access-Control-Allow-Origin'] = '*';
    res.writeHead(200, headers);
    res.end(body);
  } catch {
    send(res, 404, { error: 'not found' });
  }
}

createServer(async (req, res) => {
  const url = new URL(req.url, ORIGIN);
  try {
    if (url.pathname === '/.well-known/jwks.json') return send(res, 200, JWKS, { 'Access-Control-Allow-Origin': '*' });
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    return await asset(res, url);
  } catch (error) {
    console.error('request failed', url.pathname, error);
    return send(res, 500, { error: '系統暫時無法處理，請稍後再試。' });
  }
}).listen(PORT, 'localhost', () => console.log(`測試大廳 ${ORIGIN}`));
