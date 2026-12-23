'use client';

/**
 * «Подарунок готовий» (SPEC-26 [Г12]): після оплати подарунка — посилання для друга («Скопіювати посилання для друга») і
 * PDF-сертифікат («Завантажити сертифікат (PDF)», збирається в браузері — `lib/gift/certificate`). Десктоп — у картці
 * оформлення (вона ж права колонка сторінки), телефон — плашка над пасом (`GiftNotice`), доки її не сховають.
 * Активований чи скасований подарунок — рядок стану без дій.
 */
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { authStyles as a, Bold, ErrorLine } from '@/components/auth/AuthParts';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import type { Gift } from '@/lib/api/contracts/checkout';
import { useSession } from '@/lib/api/hooks/auth';
import { withBasePath } from '@/lib/i18n/basePath';
import { certificateTexts } from '@/lib/gift/certificateTexts';
import { useGifts } from './useGifts';
import g from './gift.module.css';

type Copy = 'idle' | 'copied' | 'failed';

/** Скопіювати посилання; не вийшло — виділити його в полі, щоб скопіювати вручну. */
function useCopy(link: string | undefined, field: React.RefObject<HTMLInputElement | null>) {
  const [state, setState] = useState<Copy>('idle');
  useEffect(() => {
    if (state !== 'copied') return;
    const id = setTimeout(() => setState('idle'), 2500);
    return () => clearTimeout(id);
  }, [state]);
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setState('copied');
    } catch {
      field.current?.select();
      setState('failed');
    }
  };
  return { state, copy };
}

/** Зібрати й зберегти PDF мовою сайту (модуль PDF вантажиться лише на натискання). */
function usePdf(gift: Gift | undefined) {
  const root = useTranslations();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const download = async () => {
    if (!gift?.link || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const { buildCertificate, loadCertificateBackground, loadCertificateFonts, savePdf } =
        await import('@/lib/gift/certificate');
      const [fonts, background] = await Promise.all([
        loadCertificateFonts(withBasePath('')),
        loadCertificateBackground(withBasePath('')),
      ]);
      const t = (key: string, values?: Record<string, string>) => root(key, values);
      const bytes = await buildCertificate({
        texts: certificateTexts(t, gift.recipientName),
        signature: gift.signature,
        link: gift.link,
        locale: gift.locale,
        fonts,
        background,
      });
      savePdf(bytes, root('gift.cert.file'));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return { busy, failed, download };
}

/** Посилання, копіювання й PDF одного подарунка `ready`. */
export function GiftActions({ gift, compact }: { gift: Gift; compact?: boolean }) {
  const t = useTranslations('gift.ready');
  const field = useRef<HTMLInputElement>(null);
  const copy = useCopy(gift.link, field);
  const pdf = usePdf(gift);
  return (
    <>
      {!compact || copy.state === 'failed' ? (
        <input
          ref={field}
          readOnly
          value={gift.link ?? ''}
          aria-label={t('copy')}
          className={g.linkBox}
          onFocus={(e) => e.currentTarget.select()}
          data-field="gift-link"
        />
      ) : null}
      <button
        type="button"
        className={cn('t2f-focus', a.btn, a.coral)}
        style={{ marginTop: '0.75rem' }}
        onClick={() => void copy.copy()}
        data-action="gift-copy"
      >
        <Icon name={copy.state === 'copied' ? 'check' : 'link'} size={18} />
        {copy.state === 'copied' ? t('copied') : t('copy')}
      </button>
      {copy.state === 'failed' ? <ErrorLine mt={6}>{t('copyFailed')}</ErrorLine> : null}
      <span role="status" className="sr-only">
        {copy.state === 'copied' ? t('copied') : ''}
      </span>
      <button
        type="button"
        className={cn('t2f-focus', a.btn, a.ghost)}
        style={{ marginTop: '0.5rem' }}
        aria-busy={pdf.busy || undefined}
        onClick={() => void pdf.download()}
        data-action="gift-pdf"
      >
        <Icon name="card" size={18} />
        {pdf.busy ? t('pdfBusy') : t('pdf')}
      </button>
      {pdf.failed ? <ErrorLine mt={6}>{t('pdfFailed')}</ErrorLine> : null}
    </>
  );
}

function Who({ gift }: { gift: Gift }) {
  const t = useTranslations('gift.ready');
  if (!gift.recipientName && !gift.signature) return null;
  return (
    <p className={g.readyWho}>
      {gift.recipientName ? <span>{t('to', { name: gift.recipientName })}</span> : null}
      {gift.signature ? <span>{t('from', { signature: gift.signature })}</span> : null}
    </p>
  );
}

/** Тіло «Подарунок готовий» у картці оформлення: `giftId` — щойно оплачений подарунок. */
export function GiftReady({ giftId, onMore }: { giftId: string; onMore: () => void }) {
  const t = useTranslations('gift.ready');
  const email = useSession().session?.user?.email ?? '';
  const { gifts, loaded, refresh } = useGifts();
  const gift = gifts.find((x) => x.id === giftId);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  // Вебхук ще не дійшов до списку (рідко): перечитати кілька разів.
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!loaded || gift || tries >= 5) return;
    const id = setTimeout(() => {
      setTries((n) => n + 1);
      refresh();
    }, 1500);
    return () => clearTimeout(id);
  }, [loaded, gift, refresh, tries]);
  return (
    <div className={g.ready} data-phase="gift-ready" data-gift-status={gift?.status ?? 'loading'}>
      <div className={g.readyHead}>
        <span role="status" className={g.readyStatus}>
          <Icon name="tick" size={16} />
          {t('status')}
        </span>
        <h3 ref={title} tabIndex={-1} className={cn(g.readyTitle, 'focus:outline-none')}>
          {t('title')}
        </h3>
        {gift ? <Who gift={gift} /> : null}
      </div>
      {!gift ? (
        <p className={g.readyText}>{loaded && tries >= 5 ? t('missing') : t('loading')}</p>
      ) : gift.status === 'ready' ? (
        <>
          <p className={g.readyText}>{t('text')}</p>
          <GiftActions gift={gift} />
          {email ? <p className={g.fine}>{t.rich('emailNote', { email, b: Bold })}</p> : null}
          <p className={g.fine} style={{ marginTop: '0.25rem' }}>
            {t('refundNote')}
          </p>
        </>
      ) : (
        <p className={g.readyText}>{gift.status === 'activated' ? t('activated') : t('revoked')}</p>
      )}
      <button
        type="button"
        className={cn('t2f-focus', a.btn, a.ghost)}
        style={{ marginTop: '1rem' }}
        onClick={onMore}
        data-action="gift-more"
      >
        {t('more')}
      </button>
    </div>
  );
}

/** Плашка «Подарунок готовий» (телефон): ті самі дії, «Сховати» запам’ятовується на пристрої. */
export function GiftNoticeCard({ gift, onHide }: { gift: Gift; onHide: () => void }) {
  const t = useTranslations('gift.ready');
  return (
    <section
      className={g.notice}
      aria-label={t('noticeLabel')}
      data-block="gift-notice"
      data-gift={gift.id}
    >
      <div className={g.noticeHead}>
        <h2 className={g.noticeTitle}>
          <Icon name="party" size={20} />
          {t('noticeLabel')}
        </h2>
        <button
          type="button"
          className={cn('t2f-focus', g.howtoLink)}
          onClick={onHide}
          data-action="gift-notice-hide"
        >
          {t('noticeHide')}
        </button>
      </div>
      <Who gift={gift} />
      <GiftActions gift={gift} compact />
    </section>
  );
}

/** Сертифікат з листа: `/pass/?gift=<id>` — показати цей подарунок (параметр прибираємо з адреси). */
export function takeGiftParam(): string | null {
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  const id = url.searchParams.get('gift');
  // `/pass/?gift` без номера — адреса першого екрана подарунка (`GiftHero`): лишається як є.
  if (!id) return null;
  url.searchParams.delete('gift');
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  return /^[\w-]{1,80}$/.test(id) ? id : null;
}
