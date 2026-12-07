import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { createApp, handleAccountRequest } from '../src/api.js';
import { HUMAN_ID } from '../src/race.js';
import { createLobbyVerifier } from '../src/lobbyTicket.js';
import { PlayerStore, decodeAccount, encodeAccount, forwardToPlayer } from '../src/worker.js';
import { canAfford } from '../../src/utils/raceRules.js';
import { ISSUER, claims, createSigner } from './tickets.js';

const GAME_ORIGIN = 'http://localhost:3176';
const signer = await createSigner();
const EMPTY = { races: 0, finished: 0, wins: 0, bestTurns: null };
const SETUP = { trackType: 'city', character: 'ALL_ROUNDER', opponents: ['SPRINTER'] };

function memoryStorage() {
  const data = new Map();
  return { data, get: async (key) => structuredClone(data.get(key)), put: async (key, value) => void data.set(key, structuredClone(value)) };
}

/** 與 dev/localServer.mjs 相同的組裝：每個帳號一份儲存。 */
function setup() {
  const stores = new Map();
  let ids = 0;
  const storeFor = (id) => stores.get(id) ?? stores.set(id, memoryStorage()).get(id);
  const app = createApp({
    verify: createLobbyVerifier({ origin: ISSUER, fetcher: async () => ({ ok: true, json: async () => ({ keys: [signer.jwk] }) }) }),
    allowedOrigins: [GAME_ORIGIN],
    dispatch: (account, request) => handleAccountRequest(account, request, storeFor(account.id), { now: () => 1_000, newId: () => `race-${++ids}` }),
  });
  return { app, stores };
}

async function call(app, path, { ticket, method = 'GET', body, origin = GAME_ORIGIN } = {}) {
  const init = { method, headers: {} };
  if (origin) init.headers.origin = origin;
  if (ticket) init.headers.authorization = `Bearer ${typeof ticket === 'function' ? await ticket() : ticket}`;
  if (body !== undefined) init.body = typeof body === 'string' ? body : JSON.stringify(body);
  const response = await app(new Request(`http://api.test${path}`, init));
  return { status: response.status, headers: response.headers, body: response.status === 204 ? null : await response.json() };
}

const post = (app, path, ticket, body) => call(app, path, { ticket, method: 'POST', body });
const act = (app, ticket, raceId, action) => post(app, '/api/races/current/actions', ticket, { raceId, action });
/** 回傳一個帳號的取票函式：每次呼叫 API 都簽一張新票證（各有自己的 jti），與前端每次呼叫都取新票相同。 */
const ticketFor = (sub, name, extra = {}) => () => signer.sign(claims({ sub, name, ...extra }));

function nextAction(race) {
  const me = race.players.find((p) => p.id === HUMAN_ID);
  return canAfford('SPRINT', me, race.track, race.weather, race.players) ? 'SPRINT' : 'RECOVER';
}

describe('API 身分', () => {
  it('缺票、錯票、給別款遊戲的票都回 401 與原因', async () => {
    const { app } = setup();
    const missing = await call(app, '/api/me');
    assert.deepEqual([missing.status, missing.body.error], [401, '缺少大廳票證']);
    const garbage = await call(app, '/api/me', { ticket: 'garbage' });
    assert.deepEqual([garbage.status, garbage.body.error], [401, '票證格式錯誤']);
    const otherGame = await call(app, '/api/me', { ticket: ticketFor('user-a', '阿明', { aud: 'reversi' }) });
    assert.deepEqual([otherGame.status, otherGame.body.error], [401, '票證不是給這款遊戲的']);
  });

  it('名稱只取票證，請求帶的名稱與帳號不採用', async () => {
    const { app, stores } = setup();
    const ticket = ticketFor('user-a', '阿明');
    const me = await call(app, '/api/me', { ticket });
    assert.equal(me.status, 200);
    assert.deepEqual(me.body, { player: { id: 'user-a', name: '阿明' }, stats: EMPTY, race: null });

    const created = await post(app, '/api/races', ticket, { ...SETUP, name: '冒名', id: 'user-b', account: { id: 'user-b' } });
    assert.equal(created.status, 200);
    assert.deepEqual(created.body.player, { id: 'user-a', name: '阿明' });
    assert.equal(created.body.race.players[0].name, '阿明');
    assert.equal(created.body.stats.races, 1);
    assert.deepEqual([...stores.keys()], ['user-a']);
  });

  it('B 拿 A 的比賽 id 行動被拒，A 的比賽不變', async () => {
    const { app } = setup();
    const a = ticketFor('user-a', '阿明');
    const b = ticketFor('user-b', '小美');
    const aRace = (await post(app, '/api/races', a, SETUP)).body.race;

    const asB = await act(app, b, aRace.id, 'SPRINT');
    assert.deepEqual([asB.status, asB.body.error], [409, '這場比賽已不存在或已被取代']);
    assert.deepEqual((await call(app, '/api/me', { ticket: a })).body.race, aRace);
    assert.deepEqual((await call(app, '/api/me', { ticket: b })).body.stats, EMPTY);
  });
});

describe('API 票證一次性', () => {
  it('同一張票證第二次使用回 401，比賽與戰績不變', async () => {
    const { app } = setup();
    const once = await ticketFor('user-a', '阿明')();
    const first = await post(app, '/api/races', once, SETUP);
    assert.equal(first.status, 200);
    const replay = await post(app, '/api/races', once, SETUP);
    assert.deepEqual([replay.status, replay.body.error], [401, '票證已使用過']);
    const me = await call(app, '/api/me', { ticket: ticketFor('user-a', '阿明') });
    assert.equal(me.body.stats.races, 1);
    assert.deepEqual(me.body.race, first.body.race);
  });

  it('沒有 jti 的票證回 401', async () => {
    const { app } = setup();
    const noJti = await signer.sign(claims({ jti: undefined }));
    const response = await call(app, '/api/me', { ticket: noJti });
    assert.deepEqual([response.status, response.body.error], [401, '票證缺少編號']);
  });

  it('已過期的 jti 從清單移除，清單不會一直變大', async () => {
    const storage = memoryStorage();
    const account = (id, exp) => ({ id: 'user-a', name: '阿明', ticket: { id, exp } });
    const request = () => new Request('http://api.test/api/me');
    await handleAccountRequest(account('old', 100), request(), storage, { now: () => 100_000 });
    await handleAccountRequest(account('new', 1_000), request(), storage, { now: () => 200_000 });
    assert.deepEqual(storage.data.get('usedTickets'), { new: 1_000 });
  });
});

describe('API 比賽', () => {
  it('開賽、一路行動到終點，戰績更新', async () => {
    const { app } = setup();
    const ticket = ticketFor('user-a', '阿明');
    let body = (await post(app, '/api/races', ticket, SETUP)).body;
    assert.equal(body.race.track.length, 22);
    for (let i = 0; i < 200 && !body.race.finished; i += 1) {
      const response = await act(app, ticket, body.race.id, nextAction(body.race));
      assert.equal(response.status, 200);
      body = response.body;
    }
    assert.equal(body.race.finished, true);
    const won = body.race.winnerId === HUMAN_ID;
    assert.deepEqual(body.stats, { races: 1, finished: 1, wins: won ? 1 : 0, bestTurns: won ? body.race.turn : null });
    const again = await act(app, ticket, body.race.id, 'RECOVER');
    assert.deepEqual([again.status, again.body.error], [400, '比賽已經結束']);
  });

  it('作弊動作與耐力不足回 400，比賽不變', async () => {
    const { app } = setup();
    const ticket = ticketFor('user-a', '阿明');
    const started = (await post(app, '/api/races', ticket, SETUP)).body;
    const bad = await act(app, ticket, started.race.id, 'TELEPORT');
    assert.deepEqual([bad.status, bad.body.error], [400, '不支援的動作']);
    const badSetup = await post(app, '/api/races', ticket, { ...SETUP, opponents: ['SPRINTER', 'SPRINTER', 'SPRINTER', 'SPRINTER'] });
    assert.deepEqual([badSetup.status, badSetup.body.error], [400, 'AI 對手要 1 到 3 位']);
    const me = await call(app, '/api/me', { ticket });
    assert.deepEqual(me.body.race, started.race);
    assert.equal(me.body.stats.races, 1);
  });

  it('開新比賽後舊比賽 id 失效，戰績保留', async () => {
    const { app } = setup();
    const ticket = ticketFor('user-a', '阿明');
    const first = (await post(app, '/api/races', ticket, SETUP)).body.race;
    const second = await post(app, '/api/races', ticket, SETUP);
    assert.equal(second.body.stats.races, 2);
    assert.equal((await act(app, ticket, first.id, 'RECOVER')).status, 409);
  });

  it('錯誤輸入：JSON、過大內容、未知路徑、缺 raceId', async () => {
    const { app } = setup();
    const ticket = ticketFor('user-a', '阿明');
    const broken = await post(app, '/api/races', ticket, '{bad');
    assert.deepEqual([broken.status, broken.body.error], [400, '請求內容不是有效的 JSON']);
    assert.equal((await post(app, '/api/races', ticket, { ...SETUP, pad: 'x'.repeat(2000) })).status, 413);
    assert.equal((await call(app, '/api/nope', { ticket })).status, 404);
    assert.equal((await post(app, '/api/races/current/actions', ticket, { action: 'RECOVER' })).status, 409);
  });
});

describe('CORS', () => {
  it('允許的來源有 CORS 標頭；預檢回 204', async () => {
    const { app } = setup();
    const preflight = await call(app, '/api/me', { method: 'OPTIONS' });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), GAME_ORIGIN);
    assert.match(preflight.headers.get('access-control-allow-headers'), /authorization/);
    const denied = await call(app, '/api/me', {});
    assert.equal(denied.headers.get('access-control-allow-origin'), GAME_ORIGIN);
  });

  it('不在白名單的來源回 403', async () => {
    const { app } = setup();
    const response = await call(app, '/api/me', { ticket: ticketFor('user-a', '阿明'), origin: 'https://evil.test' });
    assert.deepEqual([response.status, response.body.error], [403, '來源網站不在允許清單']);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
  });
});

describe('Worker 轉送', () => {
  it('只轉送驗證過的帳號，用戶端自帶的帳號標頭不會傳到 Durable Object', async () => {
    const fetch = mock.fn(async () => new Response('{}'));
    const idFromName = mock.fn((name) => `id:${name}`);
    const env = { PLAYERS: { idFromName, get: () => ({ fetch }) } };
    const request = new Request('http://api.test/api/races', {
      method: 'POST',
      headers: { 'x-lobby-account': encodeAccount({ id: 'user-b', name: '冒名', ticket: { id: 'forged', exp: 2_000 } }), authorization: 'Bearer secret', cookie: 'a=b' },
      body: JSON.stringify(SETUP),
    });
    await forwardToPlayer(env, { id: 'user-a', name: '阿明', ticket: { id: 'jti-1', exp: 2_000 } }, request);

    assert.equal(idFromName.mock.calls[0].arguments[0], 'user-a');
    const forwarded = fetch.mock.calls[0].arguments[0];
    assert.deepEqual(decodeAccount(forwarded.headers.get('x-lobby-account')), { id: 'user-a', name: '阿明', ticket: { id: 'jti-1', exp: 2_000 } });
    assert.equal(forwarded.headers.get('authorization'), null);
    assert.equal(forwarded.headers.get('cookie'), null);
  });

  it('Durable Object 以轉送的帳號（含中文暱稱）存取自己的資料', async () => {
    const storage = memoryStorage();
    const store = new PlayerStore({ storage });
    const request = new Request('http://api.test/api/me', {
      headers: { 'x-lobby-account': encodeAccount({ id: 'user-a', name: '阿明', ticket: { id: 'jti-1', exp: 2_000 } }) },
    });
    const body = await (await store.fetch(request)).json();
    assert.deepEqual(body.player, { id: 'user-a', name: '阿明' });
    assert.deepEqual(body.stats, EMPTY);
    assert.deepEqual(storage.data.get('record').account, { id: 'user-a', name: '阿明' });
  });
});