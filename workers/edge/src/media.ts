// /media/hero/*: відео банера з підтримкою Range. Workers Static Assets на Range віддають 200 з цілим файлом, без
// Content-Range (developers.cloudflare.com/workers/static-assets/billing-and-limitations/#range-requests); Safari без 206
// відео не грає. Один діапазон bytes=a-b / a- / -n → 206 з Content-Range; без Range — 200 з Accept-Ranges.
// Кеш — як у `_headers` для /media/* (доба): `_headers` на відповіді коду не діє.
const MEDIA_CACHE = 'public, max-age=86400';

export async function media(
  request: Request,
  env: { ASSETS: { fetch(req: Request): Promise<Response> } },
  url: URL,
): Promise<Response> {
  const asset = await env.ASSETS.fetch(new Request(url.toString(), { method: 'GET' }));
  if (asset.status !== 200) return asset;
  const headers = new Headers(asset.headers);
  headers.set('Cache-Control', MEDIA_CACHE);
  headers.set('Accept-Ranges', 'bytes');
  headers.delete('Content-Encoding');
  const range = request.headers.get('Range');
  const m = range?.trim().match(/^bytes=(\d*)-(\d*)$/);
  if (!m || (m[1] === '' && m[2] === '')) {
    if (request.method === 'HEAD') return new Response(null, { status: 200, headers });
    return new Response(asset.body, { status: 200, headers });
  }
  const buf = await asset.arrayBuffer();
  const size = buf.byteLength;
  let start: number;
  let end: number;
  if (m[1] === '') {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) {
    headers.set('Content-Range', `bytes */${size}`);
    headers.set('Content-Length', '0');
    return new Response(null, { status: 416, headers });
  }
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(end - start + 1));
  const body = request.method === 'HEAD' ? null : buf.slice(start, end + 1);
  return new Response(body, { status: 206, headers });
}
