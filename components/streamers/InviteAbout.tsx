/**
 * Знайомство з Time2Fest на запрошенні стрімера (дизайн затверджено власником 2026-12-23: для декого це перша сторінка
 * сайту): вступ на сцені Сіднея, чотири картки й ролик. Малюнки карток декоративні.
 */
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { PromoVideo } from '@/components/prefest/PromoVideo';
import { cn } from '@/components/primitives/cn';
import { withBasePath } from '@/lib/i18n/basePath';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import type { InviteMedia, InviteScene } from '@/lib/scene/inviteMedia';
import s from './invite.module.css';

function Scene({ scene, sizes, first = false }: { scene: InviteScene | undefined; sizes: string; first?: boolean }) {
  if (!scene) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- статичний растр сцени (статичний експорт, без next/image)
    <img src={scene.src} srcSet={scene.srcSet} sizes={sizes} alt="" decoding="async" {...(first ? { fetchPriority: 'high' as const } : { loading: 'lazy' as const })} />
  );
}

export function InviteHero({ media }: { media?: InviteMedia }) {
  const t = useTranslations('streamer.about');
  return (
    <section className={s.hero} aria-labelledby="invite-about">
      <Scene scene={media?.hero} sizes="(min-width: 1024px) 870px, 560px" first />
      <div className={s.heroText}>
        <p className={s.eyebrow}>{t('eyebrow')}</p>
        <h2 id="invite-about" className={s.heroTitle}>
          {t.rich('title', { em: (c) => <em>{c}</em> })}
        </h2>
        <p className={s.heroLead}>{t('lead')}</p>
      </div>
    </section>
  );
}

const CHAT = [
  { flag: 'jp', nick: 'Yuki', text: 'Akemashite omedetō!', lang: 'ja-Latn' },
  { flag: 'br', nick: 'Lucas', text: 'Feliz Ano Novo!', lang: 'pt' },
  { flag: 'pl', nick: 'Ola', text: 'Szczęśliwego Nowego Roku!', lang: 'pl' },
];

export function InviteTiles({ media }: { media?: InviteMedia }) {
  const t = useTranslations('streamer.about');
  // `prefest`, а не `prelaunch.prefest`: збірки обох статусів уже вливають ці тексти в `prefest`, а збірка до свята
  // вихідної гілки не має (на кнопці ролика стояла назва ключа, 2026-12-24).
  const w = useTranslations('prefest.what');
  const tiles: { key: 'live' | 'count' | 'chat' | 'stamps'; art: ReactNode }[] = [
    {
      key: 'live',
      art: (media?.live ?? []).map((x) => (
        <span key={x.src}>
          <Scene scene={x} sizes="260px" />
        </span>
      )),
    },
    {
      key: 'count',
      art: (
        <>
          <Scene scene={media?.count} sizes="520px" />
          <span className={s.clock}>
            <small>{t('countWhere')}</small>
            <b>00:12:45</b>
          </span>
        </>
      ),
    },
    {
      key: 'chat',
      art: CHAT.map((m) => (
        <span key={m.flag} className={s.msg}>
          {/* eslint-disable-next-line @next/next/no-img-element -- статичний прапор */}
          <img src={withBasePath(`/flags/round/${m.flag}.svg`)} alt="" loading="lazy" />
          <span lang={m.lang}>
            <b>{m.nick}</b> {m.text}
          </span>
        </span>
      )),
    },
    {
      key: 'stamps',
      art: ['au', 'jp', 'fr'].map((c) => (
        // eslint-disable-next-line @next/next/no-img-element -- статичний штамп
        <img key={c} src={withBasePath(`/gift/stamp-${c}-${SITE_LOCALE}.webp`)} alt="" loading="lazy" />
      )),
    },
  ];
  return (
    <section className={s.about} aria-labelledby="invite-what">
      <h2 id="invite-what" className={s.aboutTitle}>
        {t('what')}
      </h2>
      <div className={s.tiles}>
        {tiles.map((x) => (
          <article key={x.key} className={s.tile}>
            <div aria-hidden="true" className={cn(s.art, s[x.key])}>
              {x.art}
            </div>
            <h3>{t(`${x.key}Title`)}</h3>
            <p>{t(`${x.key}Text`)}</p>
          </article>
        ))}
      </div>
      {/* Ролик одразу у своїх пропорціях 16:9 - після запуску рамка не змінюється (власник 2026-12-23). */}
      {media?.video ? (
        <PromoVideo
          className={s.video}
          src={media.video.src}
          poster={media.video.poster}
          cover={media.video.cover}
          duration={media.video.duration}
          title={w('coverLong')}
          playLabel={w('coverLong')}
          playLabelShort={w('coverShort')}
        />
      ) : null}
    </section>
  );
}
