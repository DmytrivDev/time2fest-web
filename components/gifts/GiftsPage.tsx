'use client';

/**
 * «Мої подарунки» `/my-gifts/` (рішення власника 2027-01-01, ескіз `docs/eskiz-podarunky/podarunky.html`): місце власника
 * паса після свята - посвідчення «Перший сезон», два плакати на вибір, картка для друзів, Новий рік 2027/28 і «Завантажити все».
 * Усе малює браузер зі справжніх штампів. Без паса - коротке пояснення й дорога до нього; картка безплатна, вона в паспорті.
 */
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Swag } from '@/components/pass/Garland';
import o from '@/components/pass/PassOwned.module.css';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { SegmentedControl } from '@/components/primitives/SegmentedControl';
import { Skeleton } from '@/components/primitives/Skeleton';
import { trackEvent } from '@/lib/analytics/track';
import { useSession } from '@/lib/api/hooks/auth';
import { useSitePath } from '@/lib/auth/paths';
import { SITE_BASE_PATH } from '@/lib/i18n/basePath';
import { svgDataUrl } from '@/lib/offers/shareImage';
import { nextYearIcs, saveBlob, zipStore } from '@/lib/passport/memoryFiles';
import {
  buildCard,
  buildMember,
  buildPoster,
  CARD_SIZE,
  MEMBER_SIZE,
  POSTER_PX,
  POSTER_SIZE,
  posterPdf,
  rasterize,
  type CardFormat,
  type PosterStyle,
} from '@/lib/passport/memoryImage';
import { saleOpenAt } from '@/lib/pass/sale';
import { useNow } from '@/lib/time/TimeProvider';
import { useImage, useMemberText, useMemoryRows, useMemoryText } from './useMemory';
import s from './gifts.module.css';

const FILES = { story: 'time2fest-card-story.png', square: 'time2fest-card-square.png', garland: 'time2fest-poster-garlands', paper: 'time2fest-poster-paper-map', member: 'time2fest-first-season.png' } as const;
const STYLES: readonly PosterStyle[] = ['garland', 'paper'];
const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

/** Одна дія за раз: малювання великих картинок двома потоками телефон не тягне. */
function useTask() {
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const run = useCallback(
    async (id: string, work: () => Promise<void>) => {
      if (busy) return;
      setBusy(id);
      setFailed(null);
      try {
        await work();
        trackEvent('gift_download', { item_id: id });
      } catch {
        setFailed(id);
      } finally {
        setBusy(null);
      }
    },
    [busy],
  );
  return { busy, failed, run };
}

function Picture({ image, w, h, alt, className }: { image: ReturnType<typeof useImage>; w: number; h: number; alt: string; className?: string }) {
  const t = useTranslations('myGifts');
  return (
    <span className={cn(s.pic, className)} style={{ aspectRatio: `${w} / ${h}` }} aria-busy={image.svg === undefined || undefined}>
      {image.svg ? (
        // eslint-disable-next-line @next/next/no-img-element -- картинка з даних людини, її малює браузер
        <img src={svgDataUrl(image.svg)} width={w} height={h} alt={alt} decoding="async" />
      ) : image.svg === null ? (
        <span className={s.picFail}>{t('picFailed')}</span>
      ) : (
        <Skeleton variant="block" className={s.skeleton} />
      )}
    </span>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <main id="content" tabIndex={-1} className={cn(s.main, 'focus:outline-none')} data-page="S-MY-GIFTS">
      {children}
    </main>
  );
}

export function GiftsPage() {
  const t = useTranslations('myGifts');
  const { session } = useSession();
  const { ready } = useMemoryRows();
  if (!ready || !session)
    return (
      <Frame>
        <h1 className="sr-only">{t('pass.open')}</h1>
        <div className={s.wait} aria-busy="true">
          <Skeleton variant="block" className={s.skeleton} />
        </div>
      </Frame>
    );
  return <Frame>{session.hasPass ? <Gifts /> : <NoPass signedIn={!!session.user} />}</Frame>;
}

function NoPass({ signedIn }: { signedIn: boolean }) {
  const t = useTranslations('myGifts');
  const path = useSitePath();
  const open = saleOpenAt(useNow({ granularity: 'minute' }));
  return (
    <section className={s.none} data-state="no-pass">
      <h1 className={s.h1}>{t('none.title')}</h1>
      <p className={s.sub}>{t('none.text')}</p>
      <div className={s.row}>
        {open ? (
          <NextLink href={path('pass')} className={cn('t2f-focus t2f-press', s.btn, s.coral)}>
            {t('none.pass')}
          </NextLink>
        ) : null}
        {signedIn ? null : (
          <NextLink href={path('login')} className={cn('t2f-focus t2f-press', s.btn, s.ghost)}>
            {t('none.signIn')}
          </NextLink>
        )}
        <NextLink href={`${path('passport')}#card`} className={cn('t2f-focus t2f-press', s.btn, s.ghost)}>
          {t('none.card')}
        </NextLink>
      </div>
    </section>
  );
}

function Gifts() {
  const t = useTranslations('myGifts');
  const path = useSitePath();
  const { rows, name } = useMemoryRows();
  const text = useMemoryText(rows, name);
  const task = useTask();
  const has = rows.length > 0;

  const memberText = useMemberText(rows, name);
  const member = useImage(useCallback(() => buildMember(memberText), [memberText]));
  const garland = useImage(useMemo(() => (has ? () => buildPoster('garland', rows, text) : null), [has, rows, text]));
  const paper = useImage(useMemo(() => (has ? () => buildPoster('paper', rows, text) : null), [has, rows, text]));
  const story = useImage(useMemo(() => (has ? () => buildCard('story', rows, text) : null), [has, rows, text]));
  const square = useImage(useMemo(() => (has ? () => buildCard('square', rows, text) : null), [has, rows, text]));
  const posters = { garland, paper };
  const cards = { story, square };
  const images = has ? [member, garland, paper, story, square] : [member];
  const allReady = images.every((i) => i.svg);
  const anyFailed = images.some((i) => i.svg === null);

  const [style, setStyle] = useState<PosterStyle>('garland');
  const [format, setFormat] = useState<CardFormat>('story');
  const cardSvg = cards[format].svg;
  // Вікно «Поділитися» відкривається лише одразу після натискання, тож файл готуємо заздалегідь.
  const [file, setFile] = useState<{ svg: string; file: File } | null>(null);
  useEffect(() => {
    if (!cardSvg || typeof navigator.canShare !== 'function') return;
    let alive = true;
    rasterize(cardSvg, CARD_SIZE[format].w, CARD_SIZE[format].h)
      .then((b) => alive && setFile({ svg: cardSvg, file: new File([b], FILES[format], { type: 'image/png' }) }))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [cardSvg, format]);
  const shareFile = file && file.svg === cardSvg && navigator.canShare({ files: [file.file] }) ? file.file : null;

  const saveAll = () =>
    task.run('all', async () => {
      const out: { name: string; bytes: Uint8Array<ArrayBuffer> }[] = [{ name: FILES.member, bytes: await bytes(await rasterize(member.svg!, MEMBER_SIZE.w, MEMBER_SIZE.h)) }];
      if (has) {
        for (const f of ['story', 'square'] as const) out.push({ name: FILES[f], bytes: await bytes(await rasterize(cards[f].svg!, CARD_SIZE[f].w, CARD_SIZE[f].h)) });
        for (const p of STYLES) out.push({ name: `${FILES[p]}-a3.pdf`, bytes: await bytes(await posterPdf(posters[p].svg!, text.posterTitle)) });
      }
      saveBlob(zipStore(out), 'time2fest-new-year-2027.zip');
    });
  const calendar = () => {
    const ics = nextYearIcs(t('next.eventTitle'), t('next.text'), `https://time2fest.com${SITE_BASE_PATH}/`);
    saveBlob(new Blob([ics], { type: 'text/calendar;charset=utf-8' }), 'time2fest-2027-28.ics');
    trackEvent('gift_download', { item_id: 'calendar' });
  };

  const button = (id: string, label: string, kind: string | undefined, ready: boolean, go: () => void) => (
    <button
      type="button"
      className={cn('t2f-focus t2f-press', s.btn, kind)}
      disabled={!ready || (!!task.busy && task.busy !== id)}
      aria-busy={task.busy === id || undefined}
      onClick={go}
      data-action={`gift-${id}`}
    >
      {task.busy === id ? t('busy') : label}
    </button>
  );
  const fail = (...ids: string[]) =>
    task.failed && ids.includes(task.failed) ? (
      <p role="alert" className={s.alert}>
        {t('failed')}
      </p>
    ) : null;

  return (
    <>
      <section className={cn(s.sec, s.hero)}>
        <div>
          <p className={s.eyebrow}>{t('eyebrow')}</p>
          <h1 className={s.h1}>{t('title')}</h1>
          <p className={s.sub}>{has ? t('lead') : t('leadEmpty')}</p>
          <div className={s.row}>
            {has ? button('all', t('all'), s.gold, allReady, () => void saveAll()) : null}
            <NextLink href={path('passport')} className={cn('t2f-focus t2f-press', s.btn, s.ghost)}>
              {t('passport')}
            </NextLink>
          </div>
          {has ? <p className={s.note}>{t('allNote')}</p> : null}
          {fail('all')}
          {anyFailed ? (
            <p role="alert" className={s.alert}>
              {t('picFailed')}{' '}
              <button type="button" className={cn('t2f-focus', s.link)} onClick={() => images.forEach((i) => i.svg === null && i.retry())}>
                {t('retry')}
              </button>
            </p>
          ) : null}
        </div>
        <div className={s.memberCol}>
          <Picture image={member} w={MEMBER_SIZE.w} h={MEMBER_SIZE.h} alt={`${memberText.title}. ${memberText.result} ${name}. ${memberText.untilLabel} ${memberText.until}`} className={s.member} />
          {button('member', t('member.save'), s.ghost, !!member.svg, () =>
            void task.run('member', async () => saveBlob(await rasterize(member.svg!, MEMBER_SIZE.w, MEMBER_SIZE.h), FILES.member)),
          )}
          {fail('member')}
        </div>
      </section>

      {has ? (
        <>
          <section className={s.sec} aria-labelledby="gifts-poster">
            <h2 id="gifts-poster" className={s.h2}>
              {t('poster.title')}
            </h2>
            <p className={s.sub}>{t('poster.text')}</p>
            <div role="radiogroup" aria-labelledby="gifts-poster" className={s.choice}>
              {STYLES.map((p) => (
                <label key={p} className={cn(s.option, style === p && s.optionOn)}>
                  <input type="radio" name="poster-style" value={p} checked={style === p} onChange={() => setStyle(p)} className="sr-only" />
                  <Picture image={posters[p]} w={POSTER_SIZE.w} h={POSTER_SIZE.h} alt="" />
                  <span className={s.optionLabel}>
                    {t(`poster.${p}`)}
                    <span aria-hidden="true" className={s.radio} />
                  </span>
                </label>
              ))}
            </div>
            <div className={s.row}>
              {button('pdf', t('poster.pdf'), s.coral, !!posters[style].svg, () =>
                void task.run('pdf', async () => saveBlob(await posterPdf(posters[style].svg!, text.posterTitle), `${FILES[style]}-a3.pdf`)),
              )}
              {button('png', t('poster.png'), s.ghost, !!posters[style].svg, () =>
                void task.run('png', async () => saveBlob(await rasterize(posters[style].svg!, POSTER_PX.w, POSTER_PX.h), `${FILES[style]}.png`)),
              )}
            </div>
            <p className={s.note}>{t('poster.note')}</p>
            {fail('pdf', 'png')}
          </section>

          <section className={cn(s.sec, s.two)} aria-labelledby="gifts-card">
            <div className={s.cards}>
              <Picture image={story} w={1080} h={1920} alt={t('card.altStory')} className={cn(s.story, format !== 'story' && s.dim)} />
              <Picture image={square} w={1080} h={1080} alt={t('card.altSquare')} className={cn(s.square, format !== 'square' && s.dim)} />
            </div>
            <div>
              <h2 id="gifts-card" className={s.h2}>
                {t('card.title')}
              </h2>
              <p className={s.sub}>{t('card.text')}</p>
              <SegmentedControl
                label={t('card.format')}
                options={[
                  { value: 'story', label: t('card.story') },
                  { value: 'square', label: t('card.square') },
                ]}
                value={format}
                onValueChange={(v) => setFormat(v as CardFormat)}
                className={s.seg}
              />
              <div className={s.row}>
                {button('card', t('card.save'), s.coral, !!cardSvg, () =>
                  void task.run('card', async () => saveBlob(await rasterize(cardSvg!, CARD_SIZE[format].w, CARD_SIZE[format].h), FILES[format])),
                )}
                {shareFile ? (
                  <button
                    type="button"
                    className={cn('t2f-focus t2f-press', s.btn, s.ghost)}
                    onClick={() => {
                      void navigator.share({ files: [shareFile] }).then(
                        () => trackEvent('share', { method: 'native', content_type: 'gift-card' }),
                        () => undefined,
                      );
                    }}
                    data-action="gift-share"
                  >
                    <Icon name="share" size={18} />
                    {t('card.share')}
                  </button>
                ) : null}
              </div>
              {fail('card')}
            </div>
          </section>
        </>
      ) : null}

      <section className={s.sec} aria-labelledby="gifts-next">
        <div className={s.next}>
          <div>
            <p className={s.year}>2027/28</p>
            <h2 id="gifts-next" className={s.h3}>
              {t('next.title')}
            </h2>
            <p className={s.sub}>{t('next.text')}</p>
          </div>
          <button type="button" className={cn('t2f-focus t2f-press', s.btn, s.gold)} onClick={calendar} data-action="gift-calendar">
            <Icon name="calendar" size={18} />
            {t('next.calendar')}
          </button>
        </div>
      </section>

      {/* Інші свята року (власник 2027-01-02): у планах, тож ні назв, ні дат. */}
      <section className={s.sec} aria-labelledby="gifts-year" data-block="gifts-year">
        <div className={o.year}>
          <div className={o.wires} aria-hidden="true">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <span key={i}>
                <Swag />
              </span>
            ))}
          </div>
          <span className={o.tag}>{t('year.tag')}</span>
          <h2 id="gifts-year" className={o.yearTitle}>
            {t('year.title')}
          </h2>
          <p className={o.yearText}>{t('year.text')}</p>
          <p className={o.mail}>
            <Icon name="envelope" size={22} />
            {t('year.mail')}
          </p>
        </div>
      </section>
    </>
  );
}
