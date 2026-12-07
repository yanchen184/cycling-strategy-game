import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { TicketError, createLobbyVerifier, jwksFetcher, lobbyPlayerName, verifyTicket } from '../src/lobbyTicket.js';
import { ISSUER, claims, createSigner, nowSeconds } from './tickets.js';

const signer = await createSigner();
const other = await createSigner('other-key');
const options = { issuer: ISSUER, audience: 'cycling-strategy', keys: async () => [signer.jwk] };

const rejects = (ticket, message, extra = {}) =>
  assert.rejects(verifyTicket(ticket, { ...options, ...extra }), (error) => error instanceof TicketError && error.message === message);

describe('verifyTicket', () => {
  it('有效票證回傳大廳帳號與暱稱', async () => {
    const exp = nowSeconds() + 300;
    assert.deepEqual(await verifyTicket(await signer.sign(claims({ jti: 'ticket-1', exp })), options), {
      id: 'user-a',
      name: '阿明',
      ticket: { id: 'ticket-1', exp },
    });
  });

  it('格式錯誤、缺票都拒絕', async () => {
    await rejects('not-a-ticket', '票證格式錯誤');
    await rejects('', '票證格式錯誤');
    await rejects(undefined, '票證格式錯誤');
  });

  it('竄改內容後簽章無效', async () => {
    const [head, , sig] = (await signer.sign(claims())).split('.');
    const forged = Buffer.from(JSON.stringify(claims({ sub: 'user-b' }))).toString('base64url');
    await rejects(`${head}.${forged}.${sig}`, '票證簽章無效');
  });

  it('別把鑰匙簽的票證：kid 相同但簽章不符', async () => {
    const impostor = await createSigner('test-key');
    await rejects(await impostor.sign(claims()), '票證簽章無效');
  });

  it('未知 kid 會重取一次公鑰，仍找不到就拒絕', async () => {
    const keys = mock.fn(async () => [signer.jwk]);
    await rejects(await other.sign(claims()), '找不到對應的大廳公鑰', { keys });
    assert.ok(keys.mock.calls.some((call) => call.arguments[0] === true));
  });

  it('演算法、簽發者、遊戲、期限、帳號不符都拒絕', async () => {
    await rejects(await signer.sign(claims(), { alg: 'HS256' }), '票證演算法不符');
    await rejects(await signer.sign(claims({ iss: 'https://evil.test' })), '票證簽發者不符');
    await rejects(await signer.sign(claims({ aud: 'reversi' })), '票證不是給這款遊戲的');
    await rejects(await signer.sign(claims({ exp: nowSeconds() - 120 })), '票證已過期');
    await rejects(await signer.sign(claims({ iat: nowSeconds() + 600 })), '票證時間無效');
    await rejects(await signer.sign(claims({ sub: '' })), '票證缺少帳號');
    await rejects(await signer.sign(claims({ sub: '../user-b' })), '票證帳號格式不符');
    await rejects(await signer.sign(claims({ jti: undefined })), '票證缺少編號');
    await rejects(await signer.sign(claims({ jti: 'x'.repeat(129) })), '票證缺少編號');
  });

  it('暱稱依字元截到 20 字，空白暱稱用預設名稱', async () => {
    assert.equal(lobbyPlayerName('😀'.repeat(25)), '😀'.repeat(20));
    assert.equal((await verifyTicket(await signer.sign(claims({ name: '  ' })), options)).name, '大廳玩家');
  });
});

describe('jwksFetcher', () => {
  const okResponse = (keys) => ({ ok: true, json: async () => ({ keys }) });

  it('10 分鐘內用快取；refresh 至少間隔 1 分鐘', async () => {
    let now = 0;
    const fetcher = mock.fn(async () => okResponse([signer.jwk]));
    const keys = jwksFetcher(ISSUER, fetcher, () => now);
    await keys();
    await keys();
    await keys(true);
    assert.equal(fetcher.mock.callCount(), 1);
    now = 61_000;
    await keys(true);
    assert.equal(fetcher.mock.callCount(), 2);
    assert.equal(fetcher.mock.calls[0].arguments[0], `${ISSUER}/.well-known/jwks.json`);
  });

  it('大廳連不到或回錯誤時丟出 TicketError', async () => {
    await assert.rejects(jwksFetcher(ISSUER, async () => { throw new Error('down'); })(), { message: '無法取得大廳公鑰（連線失敗）' });
    await assert.rejects(jwksFetcher(ISSUER, async () => ({ ok: false, status: 503 }))(), { message: '無法取得大廳公鑰（HTTP 503）' });
    await assert.rejects(jwksFetcher(ISSUER, async () => ({ ok: true, json: async () => ({}) }))(), { message: '無法取得大廳公鑰（格式錯誤）' });
  });

  it('createLobbyVerifier 以大廳網址作為簽發者、cycling-strategy 作為對象', async () => {
    const verify = createLobbyVerifier({ origin: `${ISSUER}/`, fetcher: async () => okResponse([signer.jwk]) });
    const account = await verify(await signer.sign(claims()));
    assert.deepEqual([account.id, account.name], ['user-a', '阿明']);
  });
});
