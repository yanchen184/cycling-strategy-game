/** 測試用：產生大廳簽章金鑰並簽發 ES256 票證。 */
export const ISSUER = 'http://lobby.test';

const b64 = (bytes) => Buffer.from(bytes).toString('base64url');
const b64json = (value) => b64(new TextEncoder().encode(JSON.stringify(value)));

export async function createSigner(kid = 'test-key') {
  const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid, alg: 'ES256', use: 'sig' };
  const sign = async (payload, header = {}) => {
    const body = `${b64json({ alg: 'ES256', typ: 'JWT', kid, ...header })}.${b64json(payload)}`;
    const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, new TextEncoder().encode(body));
    return `${body}.${b64(new Uint8Array(signature))}`;
  };
  return { jwk, sign };
}

export const nowSeconds = () => Math.floor(Date.now() / 1000);

export const claims = (overrides = {}) => ({
  iss: ISSUER,
  sub: 'user-a',
  aud: 'cycling-strategy',
  name: '阿明',
  iat: nowSeconds(),
  exp: nowSeconds() + 300,
  jti: crypto.randomUUID(),
  ...overrides,
});
