/** Імена каналів, які «дав сервер» класу `test` зі слотом 32 (SPEC-16 AC-1): адаптерні тести підписуються лише за ними. */
import type { SiteChannels } from '@time2fest/contracts';

export const TEST_CHANNELS: SiteChannels = {
  siteState: 'site:spec_16_state',
  liveStreams: 'live:spec_16_streams',
  liveViewers: 'live:spec_16_viewers',
  personalPrefix: 'user:spec_16_#',
};
