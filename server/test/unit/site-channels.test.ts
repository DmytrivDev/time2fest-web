/** Channel names in the site state (SPEC-16 AC-1, [А15]): the publishing rule, with and without a class prefix. */
import { describe, expect, it } from 'vitest';
import { channelName } from '../../src/domain/realtime/channels';
import { lazySiteChannels, siteChannelsOf } from '../../src/domain/site/channels';
import { channelClassesFor, channelRegistry } from '../../src/registries/channels';

describe('siteChannelsOf', () => {
  it('gives the bare names with prefix "" (prod, rehearsal)', () => {
    expect(siteChannelsOf(channelClassesFor('production'), '')).toEqual({
      siteState: 'site:state',
      liveStreams: 'live:streams',
      liveViewers: 'live:viewers',
      personalPrefix: 'user:#',
    });
  });

  it('puts the class prefix before the stem in class test', () => {
    expect(siteChannelsOf(channelClassesFor('test'), 'spec_16_')).toEqual({
      siteState: 'site:spec_16_state',
      liveStreams: 'live:spec_16_streams',
      liveViewers: 'live:spec_16_viewers',
      personalPrefix: 'user:spec_16_#',
    });
  });

  it('personalPrefix + subject equals the name the publisher uses', () => {
    const row = channelRegistry.find((r) => r.key === 'user');
    if (row === undefined) throw new Error('no user row');
    const id = '42';
    for (const prefix of ['', 'spec_16_']) {
      expect(`${siteChannelsOf(channelRegistry, prefix).personalPrefix}${id}`).toBe(channelName(row, id, prefix));
    }
  });

  it('throws on a malformed prefix or a missing row (wiring time)', () => {
    expect(() => siteChannelsOf(channelRegistry, 'Bad-')).toThrow();
    expect(() => siteChannelsOf(channelRegistry.filter((r) => r.key !== 'live:viewers'), '')).toThrow();
    expect(() => siteChannelsOf(channelRegistry.filter((r) => r.key !== 'user'), '')).toThrow();
  });

  it('A16-06: lazy names are not frozen before the realtime prefix is wired', () => {
    let prefix: string | undefined;
    const names = lazySiteChannels(channelClassesFor('test'), () => prefix);
    expect(names().siteState).toBe('site:state');
    prefix = 'spec_16_';
    expect(names().siteState).toBe('site:spec_16_state');
    prefix = 'other_';
    expect(names().siteState).toBe('site:spec_16_state');
  });
});
