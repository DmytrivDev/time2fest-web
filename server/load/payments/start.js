/* global __ENV, open */
// SPEC-17 NFR-3: `POST /api/checkout` (start of a pass checkout) at a constant arrival rate (default 5/s, 60 s) with
// the fake Creem answering after 500 ms (`slowMs`, set by `scripts/k6.mjs --scenario payments --part start`). Every
// start is a distinct signed-in account (the runner signed each one in by email code and kept the cookies; the start
// takes no `email`, the account's verified address is the order's), so no per-subject rate
// row (5 a minute, 20 a day) is touched. Pass: p95 <= 1.5 s, no failed request, every answer 200 with a `checkoutUrl`.
import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';
import { Counter } from 'k6/metrics';

/** Requests that got no HTTP answer at all (status 0). */
export const transportErrors = new Counter('payments_transport_errors');

const seconds = (text, dflt) => {
  const m = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(text || '');
  if (!m) return dflt;
  return Number(m[1]) * { ms: 0.001, s: 1, m: 60, h: 3600 }[m[2] || 's'];
};
const apiUrl = (__ENV.API_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const hostHeader = __ENV.HOST_HEADER || '';
const origin = __ENV.ORIGIN || 'http://localhost:3000';
const priceVersion = Number(__ENV.PRICE_VERSION || '1');
const textVersion = __ENV.TEXT_VERSION || '2026-12-03';
const durationSec = seconds(__ENV.DURATION, 60);
const [rateN, rateUnit] = (__ENV.RATE || '5/s').split('/');
const timeUnit = { s: '1s', sec: '1s', min: '1m', m: '1m', h: '1h' }[rateUnit || 's'] || '1s';
const subjects = JSON.parse(open(__ENV.SUBJECTS_FILE || '/data/subjects.json'));

export const options = {
  scenarios: {
    start: {
      executor: 'constant-arrival-rate',
      rate: Number(rateN),
      timeUnit,
      duration: `${Math.max(1, Math.floor(durationSec))}s`,
      preAllocatedVUs: 20,
      maxVUs: 200,
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<=1500'],
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
  },
  summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'p(99)', 'max'],
};

export default function () {
  const n = exec.scenario.iterationInTest;
  // Each subject starts once; past the pool the runner's sizing was wrong, so the check below fails loudly.
  const cookie = subjects[n % subjects.length];
  const body = {
    product: { kind: 'pass' },
    returnPath: '/uk/pass',
    clientId: `k6-${exec.vu.idInTest}-${n}`,
    priceVersion,
    consent: { age18: true, immediateSupply: true, textVersion },
    locale: 'uk',
  };
  const headers = { 'content-type': 'application/json', origin, cookie, ...(hostHeader ? { Host: hostHeader } : {}) };
  const res = http.post(`${apiUrl}/api/checkout`, JSON.stringify(body), { headers, tags: { name: 'start' } });
  let url = null;
  try {
    url = res.json('value.checkoutUrl');
  } catch {
    url = null;
  }
  if (res.status === 0) transportErrors.add(1);
  check(res, {
    'status 200': (r) => r.status === 200,
    'checkoutUrl present': () => typeof url === 'string' && url !== '',
    'account not reused': () => n < subjects.length,
  });
}

export function handleSummary(data) {
  const d = data.metrics.http_req_duration.values;
  const line = `PAYMENTS-K6 start rate=${__ENV.RATE || '5/s'} duration=${Math.floor(durationSec)}s requests=${data.metrics.http_reqs.values.count} p95=${d['p(95)'].toFixed(1)}ms max=${d.max.toFixed(1)}ms failed=${(data.metrics.http_req_failed.values.rate * 100).toFixed(2)}% noAnswer=${data.metrics.payments_transport_errors ? data.metrics.payments_transport_errors.values.count : 0}`;
  return { stdout: `${line}\n` };
}
