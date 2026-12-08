/**
 * Workers 靜態資源不處理 Range 標頭，iOS Safari 播 mp4 要求 206 分段回應，
 * 所以 /media/* 先進 Worker，由這裡把 ASSETS 的完整回應切成請求的區段。
 */
const SINGLE_RANGE = /^bytes=(\d*)-(\d*)$/;

/**
 * @param {Request} request
 * @param {Response} asset ASSETS 回傳的完整檔案
 * @returns {Promise<Response>}
 */
export async function withByteRange(request, asset) {
  if (asset.status !== 200) return asset;
  const body = await asset.arrayBuffer();
  const size = body.byteLength;
  const headers = new Headers(asset.headers);
  headers.set('accept-ranges', 'bytes');

  const match = SINGLE_RANGE.exec(request.headers.get('range') ?? '');
  if (!match || (match[1] === '' && match[2] === '')) {
    headers.set('content-length', String(size));
    return new Response(request.method === 'HEAD' ? null : body, { status: 200, headers });
  }

  const [start, end] = match[1] === ''
    ? [Math.max(0, size - Number(match[2])), size - 1]
    : [Number(match[1]), match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1)];

  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
  }

  headers.set('content-range', `bytes ${start}-${end}/${size}`);
  headers.set('content-length', String(end - start + 1));
  return new Response(request.method === 'HEAD' ? null : body.slice(start, end + 1), { status: 206, headers });
}
