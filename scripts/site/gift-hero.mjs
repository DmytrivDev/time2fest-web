// Перший екран подарунка `/pass/#gift`: увімкнути чи вимкнути без збірки й викладення (рішення власника 2026-12-22).
//   node scripts/site/gift-hero.mjs on|off|get [--only production|rehearsal]
// Пише ключ `gift-hero` у простори Workers KV обох сайтів (`workers/edge/src/giftHero.ts`); діє за ~1 хв.
// Ключ API — лише зі змінної CLOUDFLARE_API_TOKEN (право Workers KV Storage: Edit), не друкується.
const ACCOUNT = 'e39d1720eb4bf4e31999f4fa85b45fe9';
const SPACES = { production: process.env.T2F_KV_PRODUCTION ?? 'a0598afd8a5b47498ac84d7d8b333151', rehearsal: process.env.T2F_KV_REHEARSAL ?? '9640debafbba4f1299cd2bbdbb5c7f85' };
const [cmd, , only] = process.argv.slice(2);
if (!['on', 'off', 'get'].includes(cmd)) {
  console.error('gift-hero: on | off | get [--only production|rehearsal]');
  process.exit(2);
}
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) {
  console.error('gift-hero: немає CLOUDFLARE_API_TOKEN у середовищі');
  process.exit(1);
}
let failed = false;
for (const [env, id] of Object.entries(SPACES)) {
  if (only && only !== env) continue;
  const url = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/storage/kv/namespaces/${id}/values/gift-hero`;
  const headers = { Authorization: `Bearer ${token}` };
  if (cmd !== 'get') {
    const put = await fetch(url, { method: 'PUT', headers, body: cmd });
    if (!put.ok) {
      console.error(`${env}: помилка запису ${put.status}`);
      failed = true;
      continue;
    }
  }
  const r = await fetch(url, { headers });
  const value = r.status === 404 ? 'on (ключа немає)' : r.ok ? await r.text() : `помилка читання ${r.status}`;
  if (!r.ok && r.status !== 404) failed = true;
  console.log(`${env}: ${value}`);
}
process.exit(failed ? 1 : 0);
