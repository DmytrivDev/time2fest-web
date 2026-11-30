/* global __ENV, open */
// SPEC-16 AC-56, NFR-1, NFR-2: `POST /api/chat/send` at a constant arrival rate while the AI fake answers slowly
// (`chat-ai slow 800`, set by the runner). Profiles (PROFILE env):
//   burst       1 000/min into `world`, 70 % sends from a fresh author (the `new` pool: each subject sends at most twice,
//               so it stays a new author), 30 % from the small `warm` pool (they graduate during the run). AC-56, NFR-2.
//   newauthors  20/s for 60 s, every send from a fresh author (NFR-1).
// Pass: send p95 <= 150 ms (the verdict never blocks the send), no failed request. A slow-mode refusal (429/409) is the
// product answering and is counted, not a failure. Held messages are sampled (1 in HELD_SAMPLE): the script polls the
// public history (no cookie, so held rows are invisible) until the id shows up. The time to show up is verdict -> delivery;
// with the 5 s fallback every held row is decided, so the pass is: none unresolved after 8 s and the slowest <= 6 s
// (AC-56: nothing held longer than 5 s without a decision, plus one polling step). The texts are plain greetings: the
// fallback filter never blocks them, so a held row that never shows up is a defect.
import http from 'k6/http';
import { check, sleep } from 'k6';
import exec from 'k6/execution';
import { Counter, Trend } from 'k6/metrics';
import { apiUrl, durationSec, headersOf, rateOf, room, summaryTrendStats } from './lib.js';

export const refused = new Counter('chat_send_refused');
const heldSent = new Counter('chat_held_sent');
const heldUnresolved = new Counter('chat_held_unresolved');
const heldVisible = new Trend('chat_held_visible_ms', true);

const pools = JSON.parse(open(__ENV.SUBJECTS_FILE || '/data/subjects.json'));
const profile = __ENV.PROFILE || 'burst';
const newShare = profile === 'burst' ? 0.7 : 1;
const sampleEvery = Number(__ENV.HELD_SAMPLE || '10');
const { rate, timeUnit } = rateOf(__ENV.RATE, profile === 'burst' ? '1000/min' : '20/s');

export const options = {
  scenarios: {
    sends: { executor: 'constant-arrival-rate', rate, timeUnit, duration: `${Math.max(1, Math.floor(durationSec))}s`, preAllocatedVUs: 80, maxVUs: 600 },
  },
  thresholds: {
    'http_req_duration{name:send}': ['p(95)<=150'],
    chat_held_unresolved: ['count==0'],
    chat_held_visible_ms: ['max<=6000'],
  },
  summaryTrendStats,
};

function pick(i) {
  // 7 of every 10 arrivals are fresh authors (all of them for `newauthors`).
  const fresh = newShare === 1 || i % 10 < Math.round(newShare * 10);
  if (fresh && pools.new.length > 0) return pools.new[Math.floor(i * newShare) % pools.new.length];
  return pools.warm[i % pools.warm.length];
}

function visible(id) {
  const res = http.get(`${apiUrl}/api/chat/rooms/${room}/history?limit=100`, { headers: headersOf(''), tags: { name: 'poll' } });
  try {
    return res.json('value.messages').some((m) => m.id === id);
  } catch {
    return false;
  }
}

export default function () {
  const i = exec.scenario.iterationInTest;
  const body = JSON.stringify({ clientId: `k6b-${exec.vu.idInTest}-${i}-${Date.now()}`.slice(0, 64), room, text: `Happy New Year ${i}` });
  const sentAt = Date.now();
  const res = http.post(`${apiUrl}/api/chat/send`, body, { headers: headersOf(pick(i)), tags: { name: 'send' } });
  let id = '';
  let moderation = '';
  try {
    id = res.json('value.id') || '';
    moderation = res.json('value.moderation') || '';
  } catch {
    id = '';
  }
  if (res.status !== 200 || id === '') refused.add(1);
  check(res, { 'ok or refused by a guard': (r) => r.status === 200 || r.status === 429 || r.status === 409 });
  if (moderation === 'held') {
    heldSent.add(1);
    if (i % sampleEvery === 0) {
      let seen = false;
      for (let waited = 0; waited <= 8000 && !seen; waited += 250) {
        if (waited > 0) sleep(0.25);
        seen = visible(id);
      }
      if (seen) heldVisible.add(Date.now() - sentAt);
      else heldUnresolved.add(1);
    }
  }
}

export function handleSummary(data) {
  const d = data.metrics.http_req_duration.values;
  const hv = data.metrics.chat_held_visible_ms ? data.metrics.chat_held_visible_ms.values : { 'p(95)': 0, max: 0 };
  const count = (name) => (data.metrics[name] ? data.metrics[name].values.count : 0);
  const line = `CHAT-K6 ${profile} rate=${__ENV.RATE || ''} duration=${Math.floor(durationSec)}s requests=${data.metrics.http_reqs.values.count} p95=${d['p(95)'].toFixed(1)}ms max=${d.max.toFixed(1)}ms refused=${count('chat_send_refused')} held=${count('chat_held_sent')} heldVisibleP95=${(hv['p(95)'] || 0).toFixed(0)}ms heldVisibleMax=${(hv.max || 0).toFixed(0)}ms unresolved=${count('chat_held_unresolved')}`;
  return { stdout: `${line}\n` };
}
