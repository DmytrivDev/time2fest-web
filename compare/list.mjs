// node list.mjs <old> <new> <locale> <state>: рядки «ширина шлях[~дія]»
import { existsSync, readdirSync } from 'node:fs';
const [A, B, loc, state] = process.argv.slice(2);
const pre = loc === 'en' ? '' : '/' + loc;
const has = (r, p) => existsSync(`${r}${state === 'festive' ? '/__fest' : ''}${pre}${p}index.html`) || existsSync(`${r}${pre}${p}index.html`);
const top = ['/', '/countries/', '/room/', '/tv/', '/tv-info/', '/schedule/', '/schedule/share/', '/s/', '/pass/', '/gift/', '/streamer/', '/passport/', '/rating/', '/account/', '/login/', '/signup/', '/pricing/', '/help/', '/credits/', '/terms/', '/privacy/', '/refunds/', '/rules/', '/cookies/'];
const acts = ['/~menu', '/~notif', '/pass/~menu', '/pass/~notif', '/countries/~menu', '/privacy/~menu', '/login/~notif', '/gift/~menu'];
const out = [];
for (const w of [390, 820, 1440]) for (const p of top) if (has(A, p) || has(B, p)) out.push(`${w} ${pre}${p}`);
for (const w of [390, 1440]) for (const p of acts) out.push(`${w} ${pre}${p}`);
const dir = `${A}${state === 'festive' ? '/__fest' : ''}${pre}/country`;
const c = [];
for (const d of readdirSync(dir, { withFileTypes: true })) if (d.isDirectory()) { if (existsSync(`${dir}/${d.name}/index.html`)) c.push(`/country/${d.name}/`); for (const z of readdirSync(`${dir}/${d.name}`, { withFileTypes: true })) if (z.isDirectory() && existsSync(`${dir}/${d.name}/${z.name}/index.html`)) c.push(`/country/${d.name}/${z.name}/`); }
c.filter((_, i) => i % 9 === 0).forEach((p, i) => out.push(`${i % 2 ? 1440 : 390} ${pre}${p}`));
console.log(out.join('\n'));
