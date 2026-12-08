/**
 * Cloudflare Worker 入口：驗票後把請求交給該大廳帳號專屬的 Durable Object。
 * 轉給 Durable Object 的是新建的請求，只帶驗證過的帳號，不帶用戶端的任何標頭。
 */
import { createApp, handleAccountRequest } from './api.js';
import { createLobbyVerifier } from './lobbyTicket.js';
import { withByteRange } from './media.js';

const ACCOUNT_HEADER = 'x-lobby-account';

let cached = null;

function appFor(env) {
  const key = `${env.LOBBY_ORIGIN}|${env.ALLOWED_ORIGINS}`;
  if (cached?.key === key) return cached.app;
  const verify = createLobbyVerifier({ origin: env.LOBBY_ORIGIN });
  const allowedOrigins = String(env.ALLOWED_ORIGINS ?? '').split(',').map((value) => value.trim()).filter(Boolean);
  const app = createApp({ verify, allowedOrigins, dispatch: (account, request) => forwardToPlayer(env, account, request) });
  cached = { key, app };
  return app;
}

export const encodeAccount = (account) =>
  encodeURIComponent(JSON.stringify({ id: account.id, name: account.name, ticket: { id: account.ticket.id, exp: account.ticket.exp } }));
export const decodeAccount = (value) => JSON.parse(decodeURIComponent(value));

export async function forwardToPlayer(env, account, request) {
  const stub = env.PLAYERS.get(env.PLAYERS.idFromName(account.id));
  // 標頭只能放 Latin-1，暱稱可能是中文，所以編碼後再放
  const headers = new Headers({ [ACCOUNT_HEADER]: encodeAccount(account) });
  const init = { method: request.method, headers };
  if (request.method !== 'GET' && request.method !== 'HEAD') init.body = await request.text();
  return stub.fetch(new Request(request.url, init));
}

export default {
  fetch(request, env) {
    if (new URL(request.url).pathname.startsWith('/media/')) {
      return env.ASSETS.fetch(new Request(request.url, { method: 'GET' })).then((asset) => withByteRange(request, asset));
    }
    return appFor(env)(request);
  },
};

/** 每個大廳帳號一個實例；Durable Object 依序處理同一實例的請求，對局與戰績不會互相覆蓋。 */
export class PlayerStore {
  constructor(state) {
    this.state = state;
  }

  async fetch(request) {
    const account = decodeAccount(request.headers.get(ACCOUNT_HEADER));
    return handleAccountRequest(account, request, this.state.storage);
  }
}
