/** Канал стрімера на картці автора (SPEC-27): назва (вона ж нік, власник 2026-12-23), платформа й перехід у новій вкладці. */
import { useTranslations } from 'next-intl';
import { Icon } from '@/components/primitives/Icon';
import type { StreamerChannel as Channel } from '@/lib/api/contracts/streamers';
import { platformLabel } from '@/lib/streamers/channel';
import s from './streamers.module.css';

export function StreamerChannel({ nick, channel }: { nick: string; channel: Channel }) {
  const t = useTranslations('streamer.chat');
  return (
    <section aria-label={t('channel')} className={s.channel} data-row="channel">
      <div className={s.channelTop}>
        <p className={s.channelName}>{nick}</p>
        <p className={s.channelOn}>{platformLabel(channel)}</p>
      </div>
      <a
        href={channel.url}
        target="_blank"
        rel="noopener noreferrer nofollow ugc"
        aria-label={t('openChannelAria', { name: nick })}
        className={`t2f-focus t2f-transition ${s.channelBtn}`}
      >
        {t('openChannel')}
        <Icon name="external" size={16} />
      </a>
    </section>
  );
}
