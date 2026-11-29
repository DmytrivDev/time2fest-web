/* global __ENV, open */
// SPEC-15 NFR-1: `POST /api/chat/send` at a constant arrival rate (default 20/s, 60 s) from guest subjects with a nick
// that the runner prepared (`scripts/k6.mjs --scenario chat --part send`). Subjects are used round robin, so each one
// sends far below its 2 s interval and the 40 a minute row. Pass: p95 <= 150 ms, no failed request, every answer
// `ok` with a message id. Run the served test-class server with the AI fake WITHOUT delay (moderation would add its own
// latency to the figure; plan risk of W52).
import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';
import { Counter } from 'k6/metrics';
import { apiUrl, durationSec, headersOf, rateOf, room, summaryTrendStats } from './lib.js';

export const refused = new Counter('chat_send_refused');
const subjects = JSON.parse(open(__ENV.SUBJECTS_FILE || '/data/subjects.json'));
const { rate, timeUnit } = rateOf(__ENV.RATE, '20/s');

export const options = {
  scenarios: {
    sends: { executor: 'constant-arrival-rate', rate, timeUnit, duration: `${Math.max(1, Math.floor(durationSec))}s`, preAllocatedVUs: 50, maxVUs: 300 },
  },
  thresholds: {
    'http_req_duration{name:send}': ['p(95)<=150'],
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
    chat_send_refused: ['count==0'],
  },
  summaryTrendStats,
};

export default function () {
  const i = exec.scenario.iterationInTest;
  const cookie = subjects[i % subjects.length];
  const body = JSON.stringify({ clientId: `k6-${exec.vu.idInTest}-${i}-${Date.now()}`.slice(0, 64), room, text: `Happy New Year ${i}` });
  const res = http.post(`${apiUrl}/api/chat/send`, body, { headers: headersOf(cookie), tags: { name: 'send' } });
  let id = '';
  try {
    id = res.json('value.id') || '';
  } catch {
    id = '';
  }
  if (res.status !== 200 || id === '') refused.add(1);
  check(res, { 'status 200': (r) => r.status === 200, 'message id returned': () => id !== '' });
}

export function handleSummary(data) {
  const d = data.metrics.http_req_duration.values;
  const line = `CHAT-K6 send rate=${__ENV.RATE || '20/s'} duration=${Math.floor(durationSec)}s requests=${data.metrics.http_reqs.values.count} p95=${d['p(95)'].toFixed(1)}ms max=${d.max.toFixed(1)}ms failed=${(data.metrics.http_req_failed.values.rate * 100).toFixed(2)}% refused=${data.metrics.chat_send_refused ? data.metrics.chat_send_refused.values.count : 0}`;
  return { stdout: `${line}\n` };
}
