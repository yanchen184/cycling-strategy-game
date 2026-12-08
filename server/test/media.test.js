import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withByteRange } from '../src/media.js';

const BODY = new Uint8Array(Array.from({ length: 100 }, (_, i) => i));
const asset = () => new Response(BODY, { status: 200, headers: { 'content-type': 'video/mp4', etag: '"abc"' } });
const get = (range) => new Request('https://x.test/media/a.mp4', { headers: range ? { range } : {} });

test('沒有 Range 時回 200 全檔並宣告 Accept-Ranges', async () => {
  const res = await withByteRange(get(), asset());
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('accept-ranges'), 'bytes');
  assert.equal(res.headers.get('content-length'), '100');
  assert.equal((await res.arrayBuffer()).byteLength, 100);
});

test('bytes=10-19 回 206 與對應的 10 個位元組', async () => {
  const res = await withByteRange(get('bytes=10-19'), asset());
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('content-range'), 'bytes 10-19/100');
  assert.equal(res.headers.get('content-length'), '10');
  assert.equal(res.headers.get('content-type'), 'video/mp4');
  assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
});

test('bytes=0- 回 206 全檔（iOS Safari 第一個請求）', async () => {
  const res = await withByteRange(get('bytes=0-'), asset());
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('content-range'), 'bytes 0-99/100');
});

test('bytes=0-1 回 206 兩個位元組', async () => {
  const res = await withByteRange(get('bytes=0-1'), asset());
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('content-range'), 'bytes 0-1/100');
  assert.equal((await res.arrayBuffer()).byteLength, 2);
});

test('結尾超出檔案時截到最後一個位元組', async () => {
  const res = await withByteRange(get('bytes=90-500'), asset());
  assert.equal(res.headers.get('content-range'), 'bytes 90-99/100');
});

test('bytes=-5 回最後 5 個位元組', async () => {
  const res = await withByteRange(get('bytes=-5'), asset());
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('content-range'), 'bytes 95-99/100');
});

test('起點超出檔案回 416', async () => {
  const res = await withByteRange(get('bytes=100-'), asset());
  assert.equal(res.status, 416);
  assert.equal(res.headers.get('content-range'), 'bytes */100');
});

test('格式不認得的 Range 照 200 回全檔', async () => {
  const res = await withByteRange(get('bytes=0-1,5-9'), asset());
  assert.equal(res.status, 200);
});

test('資源不是 200（例如 404）時原樣回傳', async () => {
  const missing = new Response('nope', { status: 404 });
  const res = await withByteRange(get('bytes=0-1'), missing);
  assert.equal(res.status, 404);
});
