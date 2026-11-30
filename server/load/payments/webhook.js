/* global __ENV, open */
// SPEC-17 NFR-1: `POST /api/webhooks/creem` at a constant arrival rate (default 20/s) with pre-signed
// `checkout.completed` events the runner built (`scripts/k6.mjs --scenario payments --part webhook`): one real order
// per event, a unique event id each, signed with the fake's webhook secret. The runner sweeps the `creem-webhook`
// rate counters while the run goes (600 a minute per client is a production guard, not the thing measured).
// Pass: p99 <= 2 s, max <= 10 s, no failed request, every answer 200.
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
const durationSec = seconds(__ENV.DURATION, 10);
const [rateN, rateUnit] = (__ENV.RATE || '20/s').split('/');
const timeUnit = { s: '1s', sec: '1s', min: '1m', m: '1m', h: '1h' }[rateUnit || 's'] || '1s';
// [{ body: '<exact signed bytes>', sig: '<hex>' }] — each used once (a repeat would be a duplicate answer, not a load).
const events = JSON.parse(open(__ENV.EVENTS_FILE || '/data/events.json'));

export const options = {
  scenarios: {
    webhook: {
      executor: 'constant-arrival-rate',
      rate: Number(rateN),
      timeUnit,
      duration: `${Math.max(1, Math.floor(durationSec))}s`,
      preAllocatedVUs: 20,
      maxVUs: 200,
    },
  },
  thresholds: {
    http_req_duration: ['p(99)<=2000', 'max<=10000'],
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
  },
  summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'p(99)', 'max'],
};

export default function () {
  const ev = events[exec.scenario.iterationInTest % events.length];
  const headers = { 'content-type': 'application/json', 'creem-signature': ev.sig, ...(hostHeader ? { Host: hostHeader } : {}) };
  const res = http.post(`${apiUrl}/api/webhooks/creem`, ev.body, { headers, tags: { name: 'webhook' } });
  if (res.status === 0) transportErrors.add(1);
  check(res, { 'status 200': (r) => r.status === 200 });
}

export function handleSummary(data) {
  const d = data.metrics.http_req_duration.values;
  const line = `PAYMENTS-K6 webhook rate=${__ENV.RATE || '20/s'} duration=${Math.floor(durationSec)}s requests=${data.metrics.http_reqs.values.count} p95=${d['p(95)'].toFixed(1)}ms p99=${d['p(99)'].toFixed(1)}ms max=${d.max.toFixed(1)}ms failed=${(data.metrics.http_req_failed.values.rate * 100).toFixed(2)}% noAnswer=${data.metrics.payments_transport_errors ? data.metrics.payments_transport_errors.values.count : 0}`;
  return { stdout: `${line}\n` };
}
