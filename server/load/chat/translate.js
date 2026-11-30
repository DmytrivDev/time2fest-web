/* global __ENV, open */
// SPEC-16 NFR-4: `POST /api/chat/translate` at 10 requests/s (half cached, half uncached) from pass-holder subjects while
// the AI fake answers in 1 s (`chat-ai slow 1000`, set by the runner). The runner seeded messages, granted every
// subject a pass and translated the `cached` messages into `fr` once, so those answers come from the cache. The
// `uncached` pool is each message into `es`, used once (arrival i -> message i/2), so every such request reaches the AI.
// Pass: cached p95 <= 100 ms, uncached p95 <= 3 s, no failed request, every answer 200 with text.
import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';
import { Counter } from 'k6/metrics';
import { apiUrl, durationSec, headersOf, rateOf, summaryTrendStats } from './lib.js';

export const bad = new Counter('chat_translate_bad');
const data = JSON.parse(open(__ENV.SUBJECTS_FILE || '/data/subjects.json'));
const { rate, timeUnit } = rateOf(__ENV.RATE, '10/s');

export const options = {
  scenarios: {
    translate: { executor: 'constant-arrival-rate', rate, timeUnit, duration: `${Math.max(1, Math.floor(durationSec))}s`, preAllocatedVUs: 60, maxVUs: 300 },
  },
  thresholds: {
    'http_req_duration{name:cached}': ['p(95)<=100'],
    'http_req_duration{name:uncached}': ['p(95)<=3000'],
    http_req_failed: ['rate==0'],
    chat_translate_bad: ['count==0'],
  },
  summaryTrendStats,
};

export default function () {
  const i = exec.scenario.iterationInTest;
  const cached = i % 2 === 0;
  const cookie = data.subjects[i % data.subjects.length];
  const payload = cached
    ? { messageId: data.cached[Math.floor(i / 2) % data.cached.length], to: 'fr' }
    : { messageId: data.uncached[Math.floor(i / 2) % data.uncached.length], to: 'es' };
  const res = http.post(`${apiUrl}/api/chat/translate`, JSON.stringify(payload), { headers: headersOf(cookie), tags: { name: cached ? 'cached' : 'uncached' } });
  let text = '';
  try {
    text = res.json('value.text') || '';
  } catch {
    text = '';
  }
  if (res.status !== 200 || text === '') {
    // The first failures name their answer (status, error code/reason), so a failed run says why.
    if (i < 40) console.warn(`translate ${cached ? 'cached' : 'uncached'} ${res.status} ${String(res.body).slice(0, 120)}`);
    bad.add(1);
  }
  check(res, { 'status 200': (r) => r.status === 200, 'text returned': () => text !== '' });
}

export function handleSummary(data) {
  const c = data.metrics['http_req_duration{name:cached}'];
  const u = data.metrics['http_req_duration{name:uncached}'];
  const f = (m) => (m ? m.values['p(95)'].toFixed(1) : 'n/a');
  const line = `CHAT-K6 translate rate=${__ENV.RATE || '10/s'} duration=${Math.floor(durationSec)}s requests=${data.metrics.http_reqs.values.count} cachedP95=${f(c)}ms uncachedP95=${f(u)}ms failed=${(data.metrics.http_req_failed.values.rate * 100).toFixed(2)}% bad=${data.metrics.chat_translate_bad ? data.metrics.chat_translate_bad.values.count : 0}`;
  return { stdout: `${line}\n` };
}
