/**
 * 驗證遊戲王大廳簽發的 ES256 票證，公鑰取自大廳的 /.well-known/jwks.json。
 * 只用 WebCrypto，Cloudflare Workers 與 Node 都能跑。
 */
export const DEFAULT_LOBBY_ORIGIN = 'https://game.yanchen.app';
export const LOBBY_AUDIENCE = 'cycling-strategy';
export const PLAYER_NAME_MAX_LENGTH = 20;

const MAX_TICKET_LENGTH = 4096;
const CLOCK_SKEW_SECONDS = 30;
const JWKS_TTL_MS = 10 * 60 * 1000;
const JWKS_MIN_REFRESH_MS = 60 * 1000;
const DEFAULT_NAME = '大廳玩家';
const TICKET_PATTERN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const LOBBY_ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;
const TICKET_ID_MAX_LENGTH = 128;

export class TicketError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TicketError';
  }
}

export function base64UrlToBytes(segment) {
  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function decodeJson(segment) {
  try {
    const value = JSON.parse(new TextDecoder().decode(base64UrlToBytes(segment)));
    if (value === null || typeof value !== 'object') throw new Error('not an object');
    return value;
  } catch {
    throw new TicketError('票證格式錯誤');
  }
}

const trimmed = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

/** 依字元（含表情符號）截斷，讓大廳暱稱符合遊戲的名稱長度上限。 */
export const lobbyPlayerName = (name) => [...name].slice(0, PLAYER_NAME_MAX_LENGTH).join('');

/**
 * 回傳 { id, name, ticket: { id: jti, exp } }；任何不符都丟出 TicketError，訊息可直接顯示給玩家。
 * keys(refresh) 回傳大廳公鑰；refresh 為 true 時重取（大廳換鑰匙後，舊快取找不到新的 kid）。
 */
export async function verifyTicket(ticket, { issuer, audience, keys, nowSeconds = () => Math.floor(Date.now() / 1000) }) {
  if (typeof ticket !== 'string' || ticket.length > MAX_TICKET_LENGTH || !TICKET_PATTERN.test(ticket)) {
    throw new TicketError('票證格式錯誤');
  }
  const [head, body, signature] = ticket.split('.');
  const header = decodeJson(head);
  if (header.alg !== 'ES256') throw new TicketError('票證演算法不符');

  const matches = (key) => key.kid === header.kid;
  const jwk = (await keys()).find(matches) ?? (await keys(true)).find(matches);
  if (!jwk) throw new TicketError('找不到對應的大廳公鑰');

  let valid;
  try {
    const key = await crypto.subtle.importKey(
      'jwk',
      { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      base64UrlToBytes(signature),
      new TextEncoder().encode(`${head}.${body}`),
    );
  } catch {
    valid = false;
  }
  if (!valid) throw new TicketError('票證簽章無效');

  const payload = decodeJson(body);
  const now = nowSeconds();
  if (payload.iss !== issuer) throw new TicketError('票證簽發者不符');
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audiences.includes(audience)) throw new TicketError('票證不是給這款遊戲的');
  if (typeof payload.exp !== 'number' || payload.exp + CLOCK_SKEW_SECONDS < now) throw new TicketError('票證已過期');
  if (typeof payload.iat === 'number' && payload.iat - CLOCK_SKEW_SECONDS > now) throw new TicketError('票證時間無效');
  if (typeof payload.sub !== 'string' || payload.sub === '') throw new TicketError('票證缺少帳號');
  if (!LOBBY_ID_PATTERN.test(payload.sub)) throw new TicketError('票證帳號格式不符');
  if (typeof payload.jti !== 'string' || payload.jti === '' || payload.jti.length > TICKET_ID_MAX_LENGTH) {
    throw new TicketError('票證缺少編號');
  }

  return {
    id: payload.sub,
    name: lobbyPlayerName(trimmed(payload.name) ?? DEFAULT_NAME),
    ticket: { id: payload.jti, exp: payload.exp },
  };
}

/**
 * 取大廳公鑰並快取 10 分鐘；取不到時丟出 TicketError。
 * refresh 會略過快取重取，但距上次取得不滿 1 分鐘時仍用快取，避免亂填 kid 的票證讓每次請求都打大廳。
 */
export function jwksFetcher(origin, fetcher = (url) => fetch(url), clock = () => Date.now()) {
  let cache = null;
  return async (refresh = false) => {
    const now = clock();
    if (cache && (refresh ? now - cache.fetchedAt < JWKS_MIN_REFRESH_MS : cache.expiresAt > now)) return cache.keys;
    let response;
    try {
      response = await fetcher(`${origin}/.well-known/jwks.json`);
    } catch {
      throw new TicketError('無法取得大廳公鑰（連線失敗）');
    }
    if (!response.ok) throw new TicketError(`無法取得大廳公鑰（HTTP ${response.status}）`);
    const keys = (await response.json().catch(() => null))?.keys;
    if (!Array.isArray(keys)) throw new TicketError('無法取得大廳公鑰（格式錯誤）');
    cache = { keys, expiresAt: now + JWKS_TTL_MS, fetchedAt: now };
    return keys;
  };
}

/** origin 是大廳網址；audience 是大廳 games.json 的遊戲 id。 */
export function createLobbyVerifier({ origin = DEFAULT_LOBBY_ORIGIN, audience = LOBBY_AUDIENCE, fetcher } = {}) {
  const issuer = origin.replace(/\/+$/, '');
  const keys = jwksFetcher(issuer, fetcher);
  return (ticket) => verifyTicket(ticket, { issuer, audience, keys });
}
