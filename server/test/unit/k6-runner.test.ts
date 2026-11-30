import { describe, expect, it } from 'vitest';
import { buildDockerArgs, chatEnv, chatScriptFor, K6_IMAGE, k6Env, loadDirFor, moderationEnv, parseArgs, prefixChannel, toSeconds } from '../../scripts/k6.mjs';

const BASE = ['--scenario', 'publish', '--vus', '50', '--ramp', '10s', '--duration', '60s', '--token', 'door:0.1', '--channels', 'site:state,rttest:batch,toasts'];

describe('k6 runner (AC-63)', () => {
  it('parses the arguments with defaults', () => {
    const a = parseArgs(BASE);
    expect(a).toMatchObject({ scenario: 'publish', vus: 50, ramp: '10s', duration: '60s', token: 'door:0.1', rate: '60/min', origin: '' });
    expect(a.channels).toEqual(['site:state', 'rttest:batch', 'toasts']);
    expect(parseArgs(['--scenario', 'steady', '--channels', 'a:b']).token).toBe('anon');
  });

  it.each([
    [['--scenario', 'nope', '--channels', 'a:b']],
    [['--scenario', 'steady']],
    [['--scenario', 'steady', '--channels', 'a:b', '--vus', '0']],
    [['--scenario', 'steady', '--channels', 'a:b', '--token', 'door:2']],
    [['--scenario', 'steady', '--channels', 'a:b', '--vus']],
  ])('rejects bad arguments %j', (argv) => {
    expect(() => parseArgs(argv)).toThrow();
  });

  it('prefixes channels by the AC-10 rule', () => {
    expect(prefixChannel('site:state', 'spec_06_')).toBe('site:spec_06_state');
    expect(prefixChannel('chat:world', 'spec_06_')).toBe('chat:spec_06_world');
    expect(prefixChannel('toasts', 'spec_06_')).toBe('spec_06_toasts');
    expect(prefixChannel('site:state', '')).toBe('site:state');
  });

  it('parses durations', () => {
    expect([toSeconds('90s'), toSeconds('2m'), toSeconds('500ms'), toSeconds('30')]).toEqual([90, 120, 0.5, 30]);
  });

  it('builds the docker argv with the pinned image and the env file, never the API key', () => {
    const key = 'k'.repeat(40);
    const a = parseArgs(BASE);
    const env = k6Env(a, 'spec_06_', { network: 't2f_default', wsUrl: 'ws://centrifugo:8000/connection/websocket', apiUrl: 'http://centrifugo:8000', tokensFile: '/data/tokens.json' });
    const argv = buildDockerArgs({ scenario: 'publish', loadDir: '/w/load/realtime', dataDir: '/tmp/x', envFile: '/tmp/x/k6.env', network: 't2f_default' });
    expect(argv.slice(0, 3)).toEqual(['run', '--rm', '--network']);
    expect(argv).toContain(K6_IMAGE);
    expect(K6_IMAGE).toBe('grafana/k6:2.4.0');
    expect(argv).toEqual(expect.arrayContaining(['--env-file', '/tmp/x/k6.env', '/scripts/publish.js']));
    expect(argv.join(' ')).not.toContain(key);
    expect(Object.keys(env)).not.toContain('API_KEY');
    expect(env.CHANNELS).toBe('site:spec_06_state,rttest:spec_06_batch,spec_06_toasts');
    expect(env.TOKENS_FILE).toBe('/data/tokens.json');
    expect(env).toMatchObject({ VUS: '50', RAMP: '10s', DURATION: '60s', TOKEN_SOURCE: 'door:0.1', PUBLISH_RATE: '60/min' });
  });

  it('omits the network and the data mount for a remote anonymous run', () => {
    const argv = buildDockerArgs({ scenario: 'storm', loadDir: '/l', dataDir: undefined, envFile: '/e', network: undefined });
    expect(argv).not.toContain('--network');
    expect(argv.filter((x) => x === '-v')).toHaveLength(1);
  });

  describe('SPEC-09 NFR-1 moderation scenario', () => {
    it('needs no channels and defaults to 3000/min for 5m', () => {
      const a = parseArgs(['--scenario', 'moderation']);
      expect(a).toMatchObject({ scenario: 'moderation', rate: '3000/min', duration: '5m', channels: [] });
    });

    it.each([
      [['--scenario', 'moderation', '--rate', 'fast']],
      [['--scenario', 'moderation', '--api-url', 'ftp://x']],
      [['--scenario', 'moderation', '--api-url', 'http://h:1/path']],
    ])('rejects bad arguments %j', (argv) => {
      expect(() => parseArgs(argv)).toThrow();
    });

    it('targets the host gateway with the loopback Host the door requires', () => {
      expect(moderationEnv(parseArgs(['--scenario', 'moderation']), 3009)).toEqual({
        API_URL: 'http://host.docker.internal:3009',
        HOST_HEADER: '127.0.0.1:3009',
        RATE: '3000/min',
        DURATION: '5m',
      });
      const custom = moderationEnv(parseArgs(['--scenario', 'moderation', '--api-url', 'http://10.0.0.5:4100/', '--rate', '50/s', '--duration', '30s']), 3009);
      expect(custom).toEqual({ API_URL: 'http://10.0.0.5:4100', HOST_HEADER: '127.0.0.1:4100', RATE: '50/s', DURATION: '30s' });
    });

    it('runs load/moderation/verdict.js with the host gateway and no network', () => {
      expect(loadDirFor('moderation').replaceAll('\\', '/')).toMatch(/load\/moderation$/);
      expect(loadDirFor('publish').replaceAll('\\', '/')).toMatch(/load\/realtime$/);
      const argv = buildDockerArgs({ scenario: 'moderation', loadDir: '/l', dataDir: undefined, envFile: '/e', network: undefined, hostGateway: true });
      expect(argv).toEqual(expect.arrayContaining(['--add-host', 'host.docker.internal:host-gateway', '/scripts/verdict.js']));
      expect(argv).not.toContain('--network');
    });
  });
  describe('SPEC-15 W52 chat scenario', () => {
    it('defaults to the NFR figures; --smoke shrinks the run', () => {
      expect(parseArgs(['--scenario', 'chat'])).toMatchObject({ rate: '20/s', duration: '60s', subjects: 200, subscribers: 1000, msgRate: '1000/min', reactionsPerMin: 10000, historyRate: '50/s', translateRate: '10/s', room: 'world', parts: ['send', 'traffic', 'history'], smoke: false });
      expect(parseArgs(['--scenario', 'chat', '--smoke'])).toMatchObject({ duration: '10s', subjects: 60, subscribers: 50, smoke: true });
    });
    it.each([[['--scenario', 'chat', '--part', 'beats']], [['--scenario', 'chat', '--room', 'mars']], [['--scenario', 'chat', '--subscribers', '0']]])('refuses %j', (argv) => {
      expect(() => parseArgs(argv)).toThrow();
    });
    it('keeps the presence parts unchanged and runs load/chat', () => {
      expect(parseArgs(['--scenario', 'presence']).parts).toEqual(['beats', 'claims']);
      expect(loadDirFor('chat').replaceAll('\\', '/')).toMatch(/load\/chat$/);
    });
    it('SPEC-16 parts are explicit only: not in all, with their own environments and scripts', () => {
      expect(parseArgs(['--scenario', 'chat']).parts).toEqual(['send', 'traffic', 'history']);
      for (const part of ['burst', 'newauthors', 'trusted', 'translate']) expect(parseArgs(['--scenario', 'chat', '--part', part]).parts).toEqual([part]);
      expect(() => parseArgs(['--scenario', 'chat', '--translate-rate', 'fast'])).toThrow();
      expect(chatScriptFor('newauthors')).toBe('burst');
      expect(chatScriptFor('burst')).toBe('burst');
      expect(chatScriptFor('translate')).toBe('translate');
      const a = parseArgs(['--scenario', 'chat', '--smoke']);
      expect(chatEnv(a, 3009, 'burst')).toMatchObject({ RATE: '1000/min', PROFILE: 'burst', SUBJECTS_FILE: '/data/subjects.json', ROOM: 'world' });
      expect(chatEnv(a, 3009, 'newauthors')).toMatchObject({ RATE: '20/s', PROFILE: 'newauthors' });
      expect(chatEnv(a, 3009, 'translate')).toMatchObject({ RATE: '10/s', SUBJECTS_FILE: '/data/subjects.json' });
      const argv = buildDockerArgs({ scenario: 'chat', script: chatScriptFor('newauthors'), loadDir: '/l', dataDir: '/d', envFile: '/e', network: undefined, hostGateway: true });
      expect(argv).toContain('/scripts/burst.js');
    });
    it('builds the part environments', () => {
      const a = parseArgs(['--scenario', 'chat', '--smoke']);
      expect(chatEnv(a, 3009, 'send')).toMatchObject({ API_URL: 'http://host.docker.internal:3009', HOST_HEADER: '127.0.0.1:3009', RATE: '20/s', SUBJECTS_FILE: '/data/subjects.json' });
      expect(chatEnv(a, 3009, 'traffic', 'chat:world')).toMatchObject({ CHANNEL: 'chat:world', SUBSCRIBERS: '50', MSG_RATE: '1000/min', REACTIONS_PER_MIN: '10000' });
      expect(chatEnv(a, 3009, 'history')).toMatchObject({ HISTORY_RATE: '50/s' });
    });
  });
});
