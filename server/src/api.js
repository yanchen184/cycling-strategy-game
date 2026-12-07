/**
 * 自行車策略服務端 API。身分只來自大廳票證：請求內容裡的名稱或帳號一律不採用。
 * createApp 負責 CORS 與驗票；handleAccountRequest 只處理已驗證帳號自己的資料。
 */
import { TicketError } from './lobbyTicket.js';
import { EMPTY_STATS, RaceError, applyAction, newRace, parseRaceSetup } from './race.js';

const MAX_BODY_BYTES = 1024;
const RECORD_KEY = 'record';
const USED_TICKETS_KEY = 'usedTickets';
const CLOCK_SKEW_SECONDS = 30;

const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });

const errorResponse = (status, message) => json(status, { error: message });

async function readBody(request) {
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) throw new RaceError(413, '請求內容太大');
  if (text.trim() === '') return {};
  try {
    const body = JSON.parse(text);
    if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object');
    return body;
  } catch {
    throw new RaceError(400, '請求內容不是有效的 JSON');
  }
}

const view = (record) => ({ player: record.account, stats: record.stats, race: record.race });

function requireCurrent(record, raceId) {
  if (!record.race || typeof raceId !== 'string' || record.race.id !== raceId) {
    throw new RaceError(409, '這場比賽已不存在或已被取代');
  }
  return record.race;
}

/**
 * 票證只能用一次：記下已用過的 jti 到票證過期為止。重複送同一張票證回 401。
 * 回傳要寫回的已用清單（已清掉過期的項目）。
 */
async function consumeTicket(storage, ticket, nowMs) {
  const nowSeconds = Math.floor(nowMs / 1000);
  const used = (await storage.get(USED_TICKETS_KEY)) ?? {};
  if (Object.prototype.hasOwnProperty.call(used, ticket.id)) throw new RaceError(401, '票證已使用過');
  const live = Object.fromEntries(Object.entries(used).filter(([, exp]) => exp + CLOCK_SKEW_SECONDS >= nowSeconds));
  await storage.put(USED_TICKETS_KEY, { ...live, [ticket.id]: ticket.exp });
}

/**
 * account 是驗證過的 { id, name, ticket: { id, exp } }。storage 提供 get(key) 與 put(key, value)。
 * 同一帳號的請求必須依序執行（Durable Object 與本機伺服器各自保證）。
 */
export async function handleAccountRequest(account, request, storage, { now = () => Date.now(), newId = () => crypto.randomUUID(), random } = {}) {
  try {
    await consumeTicket(storage, account.ticket, now());
    const stored = await storage.get(RECORD_KEY);
    const record = { stats: { ...EMPTY_STATS }, race: null, ...stored, account: { id: account.id, name: account.name } };
    const { pathname } = new URL(request.url);
    const route = `${request.method} ${pathname}`;

    let next = record;
    if (route === 'GET /api/me') {
      // 只讀
    } else if (route === 'POST /api/races') {
      const setup = parseRaceSetup(await readBody(request));
      const race = newRace({ id: newId(), now: now(), setup, account: record.account, random });
      next = { ...record, race, stats: { ...record.stats, races: record.stats.races + 1 } };
    } else if (route === 'POST /api/races/current/actions') {
      const { raceId, action } = await readBody(request);
      const result = applyAction(requireCurrent(record, raceId), record.stats, action);
      next = { ...record, ...result };
    } else {
      return errorResponse(404, '找不到這個 API');
    }

    if (next !== record || !stored) await storage.put(RECORD_KEY, next);
    return json(200, view(next));
  } catch (error) {
    if (error instanceof RaceError) return errorResponse(error.status, error.message);
    throw error;
  }
}

function corsHeaders(origin) {
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
}

function withHeaders(response, headers) {
  const merged = new Headers(response.headers);
  for (const [key, value] of Object.entries(headers)) merged.set(key, value);
  return new Response(response.body, { status: response.status, headers: merged });
}

/**
 * verify(ticket) 回傳 { id, name, ticket } 或丟 TicketError；dispatch(account, request) 交給該帳號的儲存處理。
 * 沒帶 Origin 的請求（非瀏覽器）照常驗票；帶了但不在白名單就拒絕。
 */
export function createApp({ verify, allowedOrigins, dispatch }) {
  const allowed = new Set(allowedOrigins);
  return async (request) => {
    const origin = request.headers.get('origin');
    if (origin && !allowed.has(origin)) return errorResponse(403, '來源網站不在允許清單');
    const cors = origin ? corsHeaders(origin) : {};
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const header = request.headers.get('authorization') ?? '';
    const ticket = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';
    if (!ticket) return withHeaders(errorResponse(401, '缺少大廳票證'), cors);

    let account;
    try {
      account = await verify(ticket);
    } catch (error) {
      if (error instanceof TicketError) return withHeaders(errorResponse(401, error.message), cors);
      console.error('verify ticket failed', error);
      return withHeaders(errorResponse(500, '伺服器錯誤'), cors);
    }

    try {
      return withHeaders(await dispatch(account, request), cors);
    } catch (error) {
      console.error('request failed', error);
      return withHeaders(errorResponse(500, '伺服器錯誤'), cors);
    }
  };
}
