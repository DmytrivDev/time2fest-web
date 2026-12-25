/**
 * Фікстура: трансляції з Facebook у даних збірки (`data/streams.json` їх не має) і заглушка їхнього iframe. Справжній
 * Facebook у тестах не відкривається ніколи: кожен запит до facebook.com перехоплено й записано в `requests`.
 */
import type { Page } from '@playwright/test';

export const FACEBOOK_IFRAME = 'iframe[data-facebook-player]';

const FRAME = `<!doctype html><meta charset="utf-8"><body style="margin:0;height:100vh;display:grid;place-items:center;background:#1c2b4a;color:#fff;font:600 18px sans-serif">Facebook (заглушка)</body>`;

/** `sourceIds` стають джерелами Facebook. Викликати до `page.goto`. */
export async function installFacebookStub(page: Page, sourceIds: readonly string[]): Promise<{ requests: string[] }> {
  const requests: string[] = [];
  await page.route(/^https?:\/\/([a-z0-9-]+\.)*(facebook\.com|facebook\.net|fbcdn\.net)\//, (route) => {
    requests.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'text/html', body: FRAME });
  });
  // Дані — у шматку JS dev-сервера: у вказаних джерел міняємо платформу й адресу.
  await page.route(/\/_next\/static\/chunks\/[^?]*data[^?]*\.js/, async (route) => {
    const res = await route.fetch();
    let body = await res.text();
    sourceIds.forEach((id, i) => {
      const re = new RegExp(`("id":\\s*"${id}",\\s*"platform":\\s*)"youtube",\\s*"videoId":\\s*"[^"]+",\\s*"url":\\s*"[^"]+"`);
      body = body.replace(re, `$1"facebook", "url": "https://www.facebook.com/video.php?v=10000000${i}"`);
    });
    return route.fulfill({ response: res, body });
  });
  return { requests };
}
