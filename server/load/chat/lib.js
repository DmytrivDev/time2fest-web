/* global __ENV */
// Shared helpers of the chat load scripts (SPEC-15 W52). Environment only; no secret is involved (loopback test doors).

export const seconds = (text, dflt) => {
  const m = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(text || '');
  if (!m) return dflt;
  return Number(m[1]) * { ms: 0.001, s: 1, m: 60, h: 3600 }[m[2] || 's'];
};

export const apiUrl = (__ENV.API_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
export const hostHeader = __ENV.HOST_HEADER || '';
export const origin = __ENV.ORIGIN || 'http://localhost:3000';
export const room = __ENV.ROOM || 'world';
export const durationSec = seconds(__ENV.DURATION, 60);

/** `N/unit` into the `constant-arrival-rate` rate and timeUnit. */
export function rateOf(text, dflt) {
  const [n, unit] = (text || dflt).split('/');
  return { rate: Number(n), timeUnit: { s: '1s', sec: '1s', min: '1m', m: '1m', h: '1h' }[unit || 's'] || '1s' };
}

/** Headers of a loopback call (the doors answer a loopback `Host` only); `cookie` of a prepared subject. */
export const headersOf = (cookie) => ({
  'content-type': 'application/json',
  origin,
  ...(cookie ? { cookie } : {}),
  ...(hostHeader ? { Host: hostHeader } : {}),
});

export const summaryTrendStats = ['avg', 'p(50)', 'p(95)', 'p(99)', 'max'];
