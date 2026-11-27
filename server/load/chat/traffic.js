/* global __ENV, __VU */
// SPEC-15 NFR-2 and NFR-3: room traffic through the test door `POST /api/_test/chat/traffic` while SUBSCRIBERS clients
// (default 1000) are subscribed to the room's Centrifugo channel (`scripts/k6.mjs --scenario chat --part traffic`).
//  - messages: MSG_RATE (default 1000/min), one regular message per door call;
//  - reactions: REACTIONS_PER_MIN (default 10000) distinct-subject reactions on ONE message, one door call a second;
//  - flush: the update ticker does not run in the `test` class, so one VU calls `POST /api/_test/chat/flush` back to back
//    (each call closes the open batches and publishes the marked `update`).
// Pass: delivery (message `createdAt` to receipt) p95 < 1 s (NFR-2); at most 4 publications a second on the channel and
// at most one `update` of the reacted message per publication (NFR-3); every subscriber connected; no failed door call.
// The server clock must be real (not frozen) for the delivery figure.
import http from 'k6/http';
import { check } from 'k6';
import { WebSocket } from 'k6/websockets';
import { Counter, Rate, Trend } from 'k6/metrics';
import { apiUrl, durationSec, headersOf, rateOf, room, seconds, summaryTrendStats } from './lib.js';

const wsUrl = __ENV.WS_URL || 'ws://centrifugo:8000/connection/websocket';
const channel = __ENV.CHANNEL || '';
const subscribers = Number(__ENV.SUBSCRIBERS || '1000');
const rampSec = seconds(__ENV.RAMP, 10);
const reactionsPerMin = Number(__ENV.REACTIONS_PER_MIN || '10000');
const msgRate = rateOf(__ENV.MSG_RATE, '1000/min');
const total = rampSec + durationSec;
const startTime = `${Math.ceil(rampSec + 2)}s`;
const runFor = `${Math.max(1, Math.floor(durationSec))}s`;

const delivery = new Trend('chat_delivery_ms', true);
const pubsPerSecond = new Trend('chat_pubs_per_second');
const updateDupes = new Counter('chat_update_dupes');
const received = new Counter('chat_messages_received');
const connectOk = new Rate('chat_connect_ok');
const closedEarly = new Counter('chat_unexpected_closes');

export const options = {
  scenarios: {
    subscribers: { executor: 'per-vu-iterations', exec: 'subscriber', vus: subscribers, iterations: 1, maxDuration: `${Math.ceil(total + 60)}s` },
    messages: { executor: 'constant-arrival-rate', exec: 'message', rate: msgRate.rate, timeUnit: msgRate.timeUnit, startTime, duration: runFor, preAllocatedVUs: 20, maxVUs: 100 },
    reactions: { executor: 'constant-arrival-rate', exec: 'react', rate: 1, timeUnit: '1s', startTime, duration: runFor, preAllocatedVUs: 5, maxVUs: 20 },
    flush: { executor: 'constant-vus', exec: 'flush', vus: 1, startTime, duration: runFor },
  },
  thresholds: {
    chat_delivery_ms: ['p(95)<1000'],
    chat_pubs_per_second: ['max<=4'],
    chat_update_dupes: ['count==0'],
    chat_connect_ok: ['rate==1'],
    chat_unexpected_closes: ['count==0'],
    chat_messages_received: ['count>0'],
    'http_req_failed{name:door}': ['rate==0'],
    checks: ['rate==1'],
  },
  summaryTrendStats,
};

/** Seeds the message the reactions go to (one `update` per batch is checked on it). */
export function setup() {
  const res = http.post(`${apiUrl}/api/_test/chat/seed`, JSON.stringify({ room, messages: [{ text: 'load target', nick: 'LoadTarget', flagCode: 'UA' }] }), {
    headers: headersOf(''),
    tags: { name: 'door' },
  });
  const ids = res.status === 200 ? res.json('value.ids') : null;
  if (!ids || !ids[0]) throw new Error(`seed door answered ${res.status}`);
  return { target: ids[0] };
}

const frames = (data) => String(data).split('\n').filter((s) => s !== '').map((s) => JSON.parse(s));
/** The envelopes of one publication: a `batch` carries several, a lone event is one. */
const envelopesOf = (pub) => {
  const d = pub && pub.data;
  if (!d) return [];
  return d.type === 'batch' && Array.isArray(d.events) ? d.events : [d];
};

export function subscriber(data) {
  const meter = __VU === 1;
  let bucket = 0;
  let inBucket = 0;
  let connected = false;
  let closedByUs = false;
  const startedAt = Date.now();
  const delayMs = subscribers > 1 ? ((__VU - 1) / subscribers) * rampSec * 1000 : 0;
  setTimeout(() => {
    const ws = new WebSocket(wsUrl);
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, connect: { name: 'k6' } }));
    ws.onmessage = (event) => {
      let list;
      try {
        list = frames(event.data);
      } catch {
        return;
      }
      for (const msg of list) {
        if (Object.keys(msg).length === 0) {
          ws.send('{}');
        } else if (msg.id === 1 && !connected) {
          if (msg.error || (msg.connect && msg.connect.error)) {
            connectOk.add(false);
            closedByUs = true;
            ws.close();
            return;
          }
          connected = true;
          ws.send(JSON.stringify({ id: 2, subscribe: { channel } }));
        } else if (msg.id === 2) {
          connectOk.add(!msg.error);
        } else if (msg.push && msg.push.pub) {
          const now = Date.now();
          let updates = 0;
          for (const e of envelopesOf(msg.push.pub)) {
            const d = e && e.data;
            if (d && d.type === 'messages') {
              for (const m of d.messages || []) {
                received.add(1);
                if (typeof m.createdAt === 'number') delivery.add(now - m.createdAt);
              }
            } else if (d && d.type === 'update' && d.id === data.target) {
              updates += 1;
            }
          }
          if (meter) {
            if (updates > 1) updateDupes.add(updates - 1);
            const s = Math.floor(now / 1000);
            if (s !== bucket) {
              if (bucket !== 0) pubsPerSecond.add(inBucket);
              bucket = s;
              inBucket = 0;
            }
            inBucket += 1;
          }
        }
      }
    };
    ws.onerror = () => {
      if (!connected) connectOk.add(false);
    };
    ws.onclose = () => {
      if (!closedByUs && Date.now() - startedAt < total * 1000) closedEarly.add(1);
    };
    setTimeout(() => {
      closedByUs = true;
      ws.close();
    }, Math.max(0, total * 1000 - (Date.now() - startedAt)));
  }, delayMs);
}

export function message() {
  const res = http.post(`${apiUrl}/api/_test/chat/traffic`, JSON.stringify({ room, messages: 1 }), { headers: headersOf(''), tags: { name: 'door' } });
  check(res, { 'traffic message 200': (r) => r.status === 200 });
}

export function react(data) {
  const body = JSON.stringify({ room, reactions: Math.round(reactionsPerMin / 60), messageId: data.target });
  const res = http.post(`${apiUrl}/api/_test/chat/traffic`, body, { headers: headersOf(''), tags: { name: 'door' } });
  check(res, { 'traffic reactions 200': (r) => r.status === 200 });
}

export function flush() {
  const res = http.post(`${apiUrl}/api/_test/chat/flush`, '{}', { headers: headersOf(''), tags: { name: 'door' } });
  check(res, { 'flush 200': (r) => r.status === 200 });
}

export function handleSummary(data) {
  const v = (name, key) => (data.metrics[name] && data.metrics[name].values[key] !== undefined ? data.metrics[name].values[key] : 'n/a');
  const f = (x) => (typeof x === 'number' ? x.toFixed(1) : x);
  const line =
    `CHAT-K6 traffic subscribers=${subscribers} msg=${__ENV.MSG_RATE || '1000/min'} reactions=${reactionsPerMin}/min duration=${Math.floor(durationSec)}s ` +
    `received=${v('chat_messages_received', 'count')} deliveryP95=${f(v('chat_delivery_ms', 'p(95)'))}ms deliveryMax=${f(v('chat_delivery_ms', 'max'))}ms ` +
    `pubsPerSecMax=${v('chat_pubs_per_second', 'max')} updateDupes=${v('chat_update_dupes', 'count')} connectOk=${f(100 * v('chat_connect_ok', 'rate'))}%`;
  return { stdout: `${line}\n` };
}
