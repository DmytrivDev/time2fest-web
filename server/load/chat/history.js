/* global __ENV */
// SPEC-15 NFR-4: `GET /api/chat/rooms/:room/history?limit=200` at a constant arrival rate (default 50/s, 60 s) on a room
// the runner seeded with 200+ messages. No cookie is sent (k6 resets its jar between iterations), so every request is a
// fresh anonymous device and the 120 a minute per device row does not cap the run. Pass: p95 <= 100 ms, no failed
// request, 200 messages in every answer.
import http from 'k6/http';
import { check } from 'k6';
import { apiUrl, durationSec, headersOf, rateOf, room, summaryTrendStats } from './lib.js';

const { rate, timeUnit } = rateOf(__ENV.HISTORY_RATE, '50/s');
const limit = Number(__ENV.HISTORY_LIMIT || '200');

export const options = {
  scenarios: {
    history: { executor: 'constant-arrival-rate', rate, timeUnit, duration: `${Math.max(1, Math.floor(durationSec))}s`, preAllocatedVUs: 20, maxVUs: 200 },
  },
  thresholds: {
    http_req_duration: ['p(95)<=100'],
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
  },
  summaryTrendStats,
};

export default function () {
  const res = http.get(`${apiUrl}/api/chat/rooms/${room}/history?limit=${limit}`, { headers: headersOf(''), tags: { name: 'history' } });
  let count = -1;
  try {
    const m = res.json('value.messages');
    count = Array.isArray(m) ? m.length : -1;
  } catch {
    count = -1;
  }
  check(res, { 'status 200': (r) => r.status === 200, 'full page of messages': () => count >= limit });
}

export function handleSummary(data) {
  const d = data.metrics.http_req_duration.values;
  const line = `CHAT-K6 history rate=${__ENV.HISTORY_RATE || '50/s'} duration=${Math.floor(durationSec)}s requests=${data.metrics.http_reqs.values.count} p95=${d['p(95)'].toFixed(1)}ms max=${d.max.toFixed(1)}ms failed=${(data.metrics.http_req_failed.values.rate * 100).toFixed(2)}%`;
  return { stdout: `${line}\n` };
}
