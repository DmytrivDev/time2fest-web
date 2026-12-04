/* global __ENV, open */
// SPEC-19 NFR-5: rating votes `PUT /api/me/rating-votes/:eventId` at a constant arrival rate (default 200/s, 60 s) from
// guest subjects the runner prepared through the test doors (`scripts/k6.mjs --scenario rating`): every subject holds
// the stamp of the event (beat before the midnight, claim after it) and the server clock is frozen after `m + 15 s`
// (the window is open). Pass: p95 <= 300 ms, no failed request, every answer 200 with the stars that were sent.
// Subjects are used round robin so none exceeds the `rating-vote` row (30 a minute; the runner sizes the pool).
import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';
import { Counter } from 'k6/metrics';

/** Requests that got no HTTP answer at all (status 0: connection dropped before the server saw them). */
export const transportErrors = new Counter('rating_transport_errors');

const seconds = (text, dflt) => {
  const m = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(text || '');
  if (!m) return dflt;
  return Number(m[1]) * { ms: 0.001, s: 1, m: 60, h: 3600 }[m[2] || 's'];
};
const apiUrl = (__ENV.API_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const hostHeader = __ENV.HOST_HEADER || '';
const origin = __ENV.ORIGIN || 'http://localhost:3000';
const eventId = __ENV.EVENT_ID || '';
const durationSec = seconds(__ENV.DURATION, 60);
const [rateN, rateUnit] = (__ENV.RATE || '200/s').split('/');
const timeUnit = { s: '1s', sec: '1s', min: '1m', m: '1m', h: '1h' }[rateUnit || 's'] || '1s';
const subjects = JSON.parse(open(__ENV.SUBJECTS_FILE || '/data/subjects.json'));

export const options = {
  scenarios: {
    votes: {
      executor: 'constant-arrival-rate',
      rate: Number(rateN),
      timeUnit,
      duration: `${Math.max(1, Math.floor(durationSec))}s`,
      preAllocatedVUs: 50,
      maxVUs: 300,
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<=300'],
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
  },
  summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'p(99)', 'max'],
};

export default function () {
  const n = exec.scenario.iterationInTest;
  const cookie = subjects[n % subjects.length];
  const stars = 1 + (n % 5);
  const headers = { 'content-type': 'application/json', origin, cookie, ...(hostHeader ? { Host: hostHeader } : {}) };
  const res = http.put(`${apiUrl}/api/me/rating-votes/${eventId}`, JSON.stringify({ stars }), { headers, tags: { name: 'vote' } });
  let got = null;
  try {
    got = res.json('value.stars');
  } catch {
    got = null;
  }
  if (res.status === 0) transportErrors.add(1);
  check(res, {
    'status 200': (r) => r.status === 200,
    'stars echoed': () => got === stars,
  });
}

export function handleSummary(data) {
  const d = data.metrics.http_req_duration.values;
  const line = `RATING-K6 votes rate=${__ENV.RATE || '200/s'} duration=${Math.floor(durationSec)}s requests=${data.metrics.http_reqs.values.count} p95=${d['p(95)'].toFixed(1)}ms max=${d.max.toFixed(1)}ms failed=${(data.metrics.http_req_failed.values.rate * 100).toFixed(2)}% noAnswer=${data.metrics.rating_transport_errors ? data.metrics.rating_transport_errors.values.count : 0}`;
  return { stdout: `${line}\n` };
}
