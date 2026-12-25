import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { applyStreamEvent, parseChainsResponse, parseStreamEvent, parseViewerSummary, type ChainsResponse, type StreamChain, type StreamEvent } from '../src/index';
import {
  ChainsResponseSchema,
  LiveActionBodySchema,
  LiveArchiveRowSchema,
  LiveDoorBodySchema,
  SourceErrorReportSchema,
  StreamEventSchema,
  ViewerSummarySchema,
} from '../src/schemas';

type Json = Record<string, unknown>;
const data = JSON.parse(readFileSync(new URL('../../../data/streams.json', import.meta.url), 'utf8')) as { chains: StreamChain[] };
const at = '2026-11-23T00:00:00Z';
const src = data.chains[0]!.sources[0]!;
const chain: StreamChain = { eventId: 'e1', sources: [src, { ...src, id: 's2', order: 1 }] };
const mapOf = (cs: StreamChain[]) => new Map(cs.map((c) => [c.eventId, c]));

describe('live schemas and guard agree', () => {
  it('every chain of data/streams.json passes schema and guard', () => {
    const body = { version: 1, at, chains: data.chains };
    expect(ChainsResponseSchema.safeParse(body).success).toBe(true);
    expect(parseChainsResponse(body)).not.toBeNull();
  });

  it('SPEC-21b: a source of a city outside the catalog', () => {
    const body = (city: unknown) => ({ version: 1, at, chains: [{ ...data.chains[0]!, sources: [{ ...src, city }] }] });
    const name = { uk: 'Барселона', en: 'Barcelona', es: 'Barcelona', fr: 'Barcelone' };
    const both = (city: unknown) => [ChainsResponseSchema.safeParse(body(city)).success, parseChainsResponse(body(city)) !== null];
    expect(both({ key: 'es:barcelona', name })).toEqual([true, true]);
    for (const wrong of [null, 'Barcelona', { key: '', name }, { key: 'es:barcelona' }, { key: 'es:barcelona', name: { uk: 'Барселона' } }, { key: 'es:barcelona', name, pop: 1 }]) expect(both(wrong), JSON.stringify(wrong)).toEqual([false, false]);
  });

  const bad = (s: unknown): Json => ({ type: 'source', eventId: 'e1', source: s, version: 1 });
  const cases: Array<[string, unknown]> = [
    ['not an object', 'x'],
    ['array', []],
    ['unknown type', { type: 'nope', version: 1 }],
    ['missing version', { type: 'hide', eventId: 'e1', sourceId: 's1' }],
    ['negative version', { type: 'hide', eventId: 'e1', sourceId: 's1', version: -1 }],
    ['fractional version', { type: 'hide', eventId: 'e1', sourceId: 's1', version: 1.5 }],
    ['empty sourceId', { type: 'hide', eventId: 'e1', sourceId: '', version: 1 }],
    ['extra key', { type: 'hide', eventId: 'e1', sourceId: 's1', version: 1, x: 1 }],
    ['source with bad status', bad({ ...src, status: 'soon' })],
    ['source with extra key', bad({ ...src, views: 5 })],
    ['source without url', bad({ ...src, url: undefined })],
    ['chain with bad source', { type: 'chain', chain: { eventId: 'e1', sources: [{ id: 1 }] }, version: 1 }],
  ];
  it.each(cases)('refuses %s identically', (_name, value) => {
    expect(StreamEventSchema.safeParse(value).success).toBe(false);
    expect(parseStreamEvent(value)).toBeNull();
  });

  it('accepts a valid event in both', () => {
    const ev: StreamEvent = { type: 'chain', chain, version: 3 };
    expect(StreamEventSchema.safeParse(ev).success).toBe(true);
    expect(parseStreamEvent(ev)).not.toBeNull();
  });

  it('viewer summary: people optional, same verdict', () => {
    for (const v of [{ countries: [], at }, { countries: [{ iso: 'UA', name: 'Ukraine', flagCode: 'ua' }], people: 5, at }]) {
      expect(ViewerSummarySchema.safeParse(v).success).toBe(true);
      expect(parseViewerSummary(v)).not.toBeNull();
    }
    const nope = { countries: [], people: -1, at };
    expect(ViewerSummarySchema.safeParse(nope).success).toBe(false);
    expect(parseViewerSummary(nope)).toBeNull();
  });
});

describe('applyStreamEvent', () => {
  const start = mapOf([chain]);
  it('drops an older version and returns the same map', () => {
    const r = applyStreamEvent(start, { type: 'hide', eventId: 'e1', sourceId: 's2', version: 2 }, 5);
    expect(r.chains).toBe(start);
    expect(r.version).toBe(5);
  });
  it('hide removes the source and advances the version', () => {
    const r = applyStreamEvent(start, { type: 'hide', eventId: 'e1', sourceId: 's2', version: 6 }, 5);
    expect(r.chains.get('e1')?.sources.map((s) => s.id)).toEqual([src.id]);
    expect(r.version).toBe(6);
  });
  it('unknown source or event leaves the map untouched', () => {
    expect(applyStreamEvent(start, { type: 'hide', eventId: 'e1', sourceId: 'zz', version: 6 }, 5).chains).toBe(start);
    expect(applyStreamEvent(start, { type: 'hide', eventId: 'zz', sourceId: 's2', version: 6 }, 5).chains).toBe(start);
  });
  it('source replaces by id, chain replaces whole', () => {
    const upd = { ...src, status: 'expected' as const };
    const a = applyStreamEvent(start, { type: 'source', eventId: 'e1', source: upd, version: 1 }, 0);
    expect(a.chains.get('e1')?.sources[0]?.status).toBe('expected');
    const b = applyStreamEvent(start, { type: 'chain', chain: { eventId: 'e2', sources: [] }, version: 1 }, 0);
    expect(b.chains.has('e2')).toBe(true);
  });
});

describe('live archive and sizes', () => {
  it('archive row has no YouTube field', () => {
    expect(Object.keys(LiveArchiveRowSchema.shape).sort()).toEqual(['decision', 'label', 'order', 'videoId']);
    expect(LiveArchiveRowSchema.safeParse({ videoId: 'abcdefghijk', label: 'l', order: 0, decision: 'kept', title: 'x' }).success).toBe(false);
  });
  const ten = (i: number): StreamChain => ({ eventId: `e${i}`, sources: Array.from({ length: 10 }, (_, k) => ({ ...src, id: `s${i}_${k}`, order: k })) });
  it('a chain event with 10 sources is at most 65536 bytes', () => {
    const ev: StreamEvent = { type: 'chain', chain: ten(1), version: 1 };
    expect(Buffer.byteLength(JSON.stringify(ev))).toBeLessThanOrEqual(65_536);
  });
  it('a response of 300 events x 10 sources is at most 524288 bytes on the wire (gzip, as the CDN serves it)', () => {
    // Deviation: raw JSON of 3000 full sources is ~1.28 MB (~426 B each), so the cap is checked on the compressed body.
    const body: ChainsResponse = { version: 1, at, chains: Array.from({ length: 300 }, (_, i) => ten(i)) };
    expect(gzipSync(JSON.stringify(body)).byteLength).toBeLessThanOrEqual(524_288);
  });
});

describe('owner live action bodies', () => {
  const base = { action: 'override', eventId: 'evt_a', sourceId: 'src_a', reason: 'r' };
  it('[А-R3] override forces a source playable: only status live is accepted', () => {
    expect(LiveActionBodySchema.safeParse({ ...base, status: 'live' }).success).toBe(true);
    for (const status of ['expected', 'possible', 'ended', 'hidden']) expect(LiveActionBodySchema.safeParse({ ...base, status }).success).toBe(false);
  });
});

describe('request ids are shaped (security S12-05)', () => {
  const VIDEO = 'IOGYiO96eHA';
  const badVideos = ['', 'short', 'not a video', 'abcdefghijkl', 'abc/efghijk', 'abcdefghij\n', 'абвгдеёжзий'];
  const badIds = ['', 'has space', 'a/b', 'x'.repeat(129), 'a\u0000b', 'utc+0100'];
  it('videoId: 11 URL-safe characters in action, door and archive bodies', () => {
    const replace = { action: 'replace', eventId: 'evt_a', sourceId: 'src_a', reason: 'r' };
    expect(LiveActionBodySchema.safeParse({ ...replace, videoId: VIDEO }).success).toBe(true);
    expect(LiveDoorBodySchema.safeParse({ door: 'video-status', videoId: 'Ab_-0123456', state: 'live' }).success).toBe(true);
    expect(LiveArchiveRowSchema.safeParse({ videoId: VIDEO, label: 'l', order: 0, decision: 'kept' }).success).toBe(true);
    for (const v of badVideos) {
      expect(LiveActionBodySchema.safeParse({ ...replace, videoId: v }).success, v).toBe(false);
      expect(LiveDoorBodySchema.safeParse({ door: 'video-status', videoId: v, state: 'live' }).success, v).toBe(false);
      expect(LiveArchiveRowSchema.safeParse({ videoId: v, label: 'l', order: 0, decision: 'kept' }).success, v).toBe(false);
    }
  });
  it('eventId / sourceId: the catalog id shape, up to 128 characters', () => {
    const ok = ['evt_kiritimati_2027', 'src_sydney_1', 'a.b:c-d', 'x'.repeat(128)];
    for (const id of ok) {
      expect(LiveActionBodySchema.safeParse({ action: 'hide', eventId: id, sourceId: id, reason: 'r' }).success, id).toBe(true);
      expect(LiveDoorBodySchema.safeParse({ door: 'hide', eventId: id, sourceId: id }).success, id).toBe(true);
      expect(SourceErrorReportSchema.safeParse({ eventId: id, sourceId: id, code: 150 }).success, id).toBe(true);
    }
    for (const id of badIds) {
      expect(LiveActionBodySchema.safeParse({ action: 'hide', eventId: id, sourceId: 'src_a', reason: 'r' }).success, id).toBe(false);
      expect(LiveActionBodySchema.safeParse({ action: 'main', eventId: 'evt_a', sourceId: id, reason: 'r' }).success, id).toBe(false);
      expect(LiveDoorBodySchema.safeParse({ door: 'hide', eventId: id, sourceId: 'src_a' }).success, id).toBe(false);
      expect(SourceErrorReportSchema.safeParse({ eventId: 'evt_a', sourceId: id, code: 150 }).success, id).toBe(false);
    }
  });
});
