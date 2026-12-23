'use client';

/** Вкладка «Стрімери» в чаті (SPEC-27): хто зі стрімерів зараз на сайті; рядок відкриває картку автора. */
import { useTranslations } from 'next-intl';
import { Icon } from '@/components/primitives/Icon';
import { Skeleton } from '@/components/primitives/Skeleton';
import type { StreamerPublic } from '@/lib/api/contracts/streamers';
import { useStreamerDirectory } from '@/lib/api/hooks/streamers';
import { platformLabel } from '@/lib/streamers/channel';
import { StreamerFace, StreamerTick } from './StreamerFace';
import s from './streamers.module.css';

export function StreamersTab({ countryName, onOpen }: { countryName?: (flagCode: string) => string | undefined; onOpen: (streamer: StreamerPublic) => void }) {
  const t = useTranslations('streamer.chat');
  const { online, ready, failed } = useStreamerDirectory();
  if (!ready && !failed) {
    return (
      <div className={s.list} aria-busy="true" data-row="streamers-loading">
        <span className="sr-only" role="status">
          {t('loading')}
        </span>
        <div className="flex flex-col gap-4 px-3.5 py-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} variant="chat-line" />
          ))}
        </div>
      </div>
    );
  }
  if (online.length === 0) {
    return (
      <div className={s.list} data-row="streamers-empty">
        <div className={s.empty} role="status">
          <span aria-hidden="true" className={s.emptyIcon}>
            <Icon name="users" size={22} />
          </span>
          {ready ? (
            <>
              <h2 className={s.emptyTitle}>{t('emptyTitle')}</h2>
              <p className={s.emptyText}>{t('emptyText')}</p>
            </>
          ) : (
            <p className={s.emptyText}>{t('failed')}</p>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className={`${s.list} t2f-chat-log`} data-row="streamers">
      <ul className={s.rows} aria-label={t('listLabel')}>
        {online.map((p) => (
          <li key={p.authorId}>
            <button type="button" className={`t2f-focus t2f-transition ${s.row}`} onClick={() => onOpen(p)} data-streamer={p.authorId}>
              <StreamerFace avatar={p.avatar} flagCode={p.flagCode} size="row" name={countryName?.(p.flagCode)} />
              <span className={s.who}>
                <span className={s.nick}>
                  <span>{p.nick}</span>
                  <StreamerTick />
                </span>
                {p.channel ? (
                  <span className={s.about}>
                    <span>{p.channel.name}</span>
                    <span aria-hidden="true">·</span>
                    <span>{platformLabel(p.channel)}</span>
                  </span>
                ) : null}
              </span>
              <Icon name="chevron-right" size={16} className={s.chev} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
