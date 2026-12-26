/** SPEC-27 S5 (AC-10, AC-13, AC-14): the `streamers:*` commands of `pnpm run ops` over fake ports. */
import { describe, expect, it, vi } from 'vitest';
import { parseOpsArgs, runOps, type OpsCliPorts } from '../../src/cli/ops';
import type { InviteInput } from '../../src/domain/streamers/invites';

const FILE = 'nick,platform,channel_name,channel_url,locale\nAlex,twitch,,https://twitch.tv/alex,\nMia,youtube,"Mia, live",https://youtube.com/@mia,uk\n';

function setup(over: { file?: string; siteUrl?: string | null; purged?: boolean; found?: boolean; bucket?: boolean } = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const outcome = () => (over.found === false ? ('not-found' as const) : ('done' as const));
  const service = {
    importInvites: vi.fn(async (rows: readonly InviteInput[], apply: boolean) => rows.map((input, i) => ({ input, code: i === 0 ? 'ABCD2345' : apply ? 'WXYZ6789' : null, created: i !== 0 }))),
    inviteLog: async () => [
      { code: 'ABCD2345', nick: 'Alex', status: 'used', createdAt: Date.UTC(2026, 11, 23), activatedAt: Date.UTC(2026, 11, 24), openedAt: Date.UTC(2026, 11, 24), opens: 3 },
      { code: 'WXYZ6789', nick: 'Mia', status: 'ready', createdAt: Date.UTC(2026, 11, 23), activatedAt: null, openedAt: null, opens: 0 },
    ],
    setHidden: vi.fn(async () => outcome()),
    clearAvatar: vi.fn(async () => outcome()),
    revoke: vi.fn(async () => outcome()),
  };
  const applications = {
    decide: vi.fn(async (i: { action: string }) => (i.action === 'approve' ? { ok: true, state: 'approved', repeated: false } : { ok: false, refusal: 'approved' })),
    erase: vi.fn(async () => true),
  };
  const purge = vi.fn(async () => over.purged ?? true);
  const close = vi.fn(async () => undefined);
  const open = vi.fn(async () => ({ streamers: { service, ...(over.bucket === false ? {} : { applications }), siteUrl: over.siteUrl ?? null, purge }, close }) as unknown as OpsCliPorts);
  const readInput = vi.fn((file: string) => {
    if (over.file === 'missing') throw new Error(`ENOENT secret/path/${file}`);
    return over.file ?? FILE;
  });
  const run = (...argv: string[]) => runOps(argv, { out: (l) => out.push(l), err: (l) => err.push(l) }, { open, openRestore: () => 'unused', now: () => 0, readInput });
  return { run, out, err, service, applications, purge, open, close, readInput };
}

describe('ops streamers: arguments', () => {
  it.each([
    [['streamers:invites', 'import', '--file', '-'], { cmd: 'streamers:invites-import', file: '-', apply: false, origin: null }],
    [['streamers:invites', 'import', '--file', 'a.csv', '--apply', '--origin', 'https://rehearsal.time2fest.com'], { cmd: 'streamers:invites-import', file: 'a.csv', apply: true, origin: 'https://rehearsal.time2fest.com' }],
    [['streamers:invites', 'log'], { cmd: 'streamers:invites-log' }],
    [['streamers:hide', '--nick', 'Олена'], { cmd: 'streamers:hide', nick: 'Олена' }],
  ])('%j', (argv, command) => expect(parseOpsArgs(argv)).toEqual({ ok: true, command }));

  it.each([
    [['streamers:invites']],
    [['streamers:invites', 'import']],
    [['streamers:invites', 'import', '--file', 'a', '--origin', 'http://time2fest.com']],
    [['streamers:invites', 'import', '--file', 'a', '--origin', 'https://time2fest.com/uk']],
    [['streamers:invites', 'log', '--all']],
    [['streamers:hide']],
    [['streamers:applications']],
    [['streamers:applications', 'publish', '--id', 'a'.repeat(32)]],
    [['streamers:applications', 'approve', '--id', '../x']],
    [['streamers:applications', 'approve']],
    [['streamers:revoke', '--nick', ' ']],
    [['streamers:drop', '--nick', 'x']],
  ])('refuses %j before any connection', async (argv) => {
    const t = setup();
    expect(await t.run(...argv)).toBe(2);
    expect(t.open).not.toHaveBeenCalled();
  });
});

describe('ops streamers: runs', () => {
  it('a dry run prints the CSV without new codes and creates nothing', async () => {
    const t = setup();
    expect(await t.run('streamers:invites', 'import', '--file', '-')).toBe(0);
    expect(t.readInput).toHaveBeenCalledWith('-');
    expect(t.service.importInvites).toHaveBeenCalledWith(expect.any(Array), false);
    expect(t.out).toEqual([
      'nick,platform,channel_name,channel_url,locale,code,link',
      'Alex,twitch,Alex,https://twitch.tv/alex,en,ABCD2345,https://time2fest.com/streamer/ABCD2345',
      'Mia,youtube,"Mia, live",https://youtube.com/@mia,uk,,',
    ]);
    expect(t.err.join('\n')).toContain('dry run, would create 1, already there 1, rejected 0');
    expect(t.close).toHaveBeenCalled();
  });

  it('--apply gives every row its code and a link of the chosen host and language', async () => {
    const t = setup({ siteUrl: 'https://rehearsal.time2fest.com' });
    expect(await t.run('streamers:invites', 'import', '--file', 'x.csv', '--apply')).toBe(0);
    expect(t.out[2]).toContain('WXYZ6789,https://rehearsal.time2fest.com/uk/streamer/WXYZ6789');
    const o = setup({ siteUrl: 'https://rehearsal.time2fest.com' });
    await o.run('streamers:invites', 'import', '--file', 'x.csv', '--apply', '--origin', 'https://time2fest.com');
    expect(o.out[1]).toContain('https://time2fest.com/streamer/');
  });

  it('rejected rows: the good ones are imported, the bad ones named by line, exit 1', async () => {
    const t = setup({ file: `${FILE}Bad,twitch,x,ftp://a.b/c,en\n` });
    expect(await t.run('streamers:invites', 'import', '--file', 'x.csv', '--apply')).toBe(1);
    expect(t.out).toHaveLength(3);
    expect(t.err[0]).toMatch(/^ops: rejected line 4: /);
  });

  it('an unreadable file or a wrong header stops before any connection, without the path in the message', async () => {
    for (const file of ['missing', 'a,b\n1,2\n']) {
      const t = setup({ file });
      expect(await t.run('streamers:invites', 'import', '--file', 'x.csv')).toBe(2);
      expect(t.open).not.toHaveBeenCalled();
      expect(t.err.join()).not.toContain('secret/path');
    }
  });

  it('log: code, nick, status and dates only (AC-13)', async () => {
    const t = setup();
    expect(await t.run('streamers:invites', 'log')).toBe(0);
    expect(t.out).toEqual(['code,nick,status,created_at,activated_at,opened_at,opens', 'ABCD2345,Alex,used,2026-12-23T00:00:00.000Z,2026-12-24T00:00:00.000Z,2026-12-24T00:00:00.000Z,3', 'WXYZ6789,Mia,ready,2026-12-23T00:00:00.000Z,,,0']);
  });

  it('hide / unhide / clear-avatar / revoke act and purge the edge copy; an unknown nick is exit 2 without a purge', async () => {
    const t = setup();
    for (const verb of ['hide', 'unhide', 'clear-avatar', 'revoke']) expect(await t.run(`streamers:${verb}`, '--nick', 'Alex')).toBe(0);
    expect(t.service.setHidden.mock.calls).toEqual([['Alex', true], ['Alex', false]]);
    expect(t.service.clearAvatar).toHaveBeenCalledWith('Alex');
    expect(t.service.revoke).toHaveBeenCalledWith('Alex');
    expect(t.purge).toHaveBeenCalledTimes(4);
    const n = setup({ found: false });
    expect(await n.run('streamers:hide', '--nick', 'Nobody')).toBe(2);
    expect(n.purge).not.toHaveBeenCalled();
    expect(n.err.join()).not.toContain('Nobody');
  });

  it('applications: one JSON line, a refusal is an answer; the letter is not the command\'s work', async () => {
    const t = setup();
    const id = 'a'.repeat(32);
    expect(await t.run('streamers:applications', 'approve', '--id', id)).toBe(0);
    expect(await t.run('streamers:applications', 'reject', '--id', id)).toBe(0);
    expect(await t.run('streamers:applications', 'delete', '--id', id)).toBe(0);
    expect(t.out.map((l) => JSON.parse(l) as unknown)).toEqual([{ ok: true, state: 'approved', repeated: false }, { ok: false, refusal: 'approved' }, { ok: true, erased: true }]);
    expect(t.applications.decide.mock.calls[0]).toEqual([{ id, action: 'approve', by: 'dashboard' }]);
    expect(await setup({ bucket: false }).run('streamers:applications', 'approve', '--id', id)).toBe(1);
  });

  it('a failed purge does not fail the action', async () => {
    const t = setup({ purged: false });
    expect(await t.run('streamers:hide', '--nick', 'Alex')).toBe(0);
    expect(JSON.parse(t.out[0]!)).toMatchObject({ ok: true, purged: false });
  });
});
