'use client';

/**
 * O-SHARE — «Поділитися штампом» (FR-065, Phone-/Desk-Share). Вікно з вибором (`form`): телефон — Sheet під плеєром,
 * десктоп — ChatSlotPanel на місці чату. Прев’ю картки 9:16 і 1:1; дії: системний шеринг (завжди перший, коралова),
 * WhatsApp, «Копіювати посилання», «Завантажити зображення»; стани «генерується» (скелетон, поки картка малюється)
 * і «скопійовано». Набір кнопок — за EXPERIENCE (ІНВ I-41: артборд мав Telegram / Instagram Stories — узгодити з власником).
 *
 * `ShareContent` — вигляд (історії, тести); `shareWindowSpec` — готове вікно для `OverlayManager` зі `Stamp`.
 */
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useMemo, useState, type ReactNode } from 'react';
import { Button } from '@/components/primitives/Button';
import { cn } from '@/components/primitives/cn';
import { SegmentedControl } from '@/components/primitives/SegmentedControl';
import { Skeleton } from '@/components/primitives/Skeleton';
import type { OverlaySpec } from '@/components/shell/OverlayManager';
import { SHARE_SIZE, svgDataUrl, svgToPngBlob, type ShareRatio } from '@/lib/offers/shareImage';
import { useRegisterCoral } from '@/lib/overlay/coral';
import type { StampEntry } from './Stamp';
import { funnelShare } from '@/lib/analytics/funnel';
import { trackEvent } from '@/lib/analytics/track';

export const SHARE_WINDOW_ID = 'O-SHARE';

export interface ShareContentProps {
  /** Що відкриється за посиланням. */
  url: string;
  /** Системний шеринг (за замовчуванням `navigator.share`; без нього кнопка копіює посилання). */
  onNativeShare?: (payload: { title: string; text: string; url: string }) => Promise<void> | void;
  /** Растеризація картки для «Завантажити зображення» (за замовчуванням canvas). */
  renderPng?: (svg: string, width: number, height: number) => Promise<Blob>;
  /** Збереження PNG; за замовчуванням — завантаження через `<a download>`. */
  onDownload?: (blob: Blob, filename: string) => void;
  /** Картка: SVG для формату. */
  svgFor: (ratio: ShareRatio) => string;
  /** Картинки картки завантажені; поки ні - скелетон, і зберегти недомальовану не можна. */
  ready?: boolean;
  /** Опис прев’ю для зчитувача. */
  previewAlt: string;
  /** Текст для системного шерингу й WhatsApp. */
  shareText: string;
  /** Початок імені файлу PNG (`time2fest-stamp`). */
  fileStem?: string;
  /** GA4 `share`: що поширюють (`content_type`) і що саме (`item_id`, напр. ISO країни); без — `fileStem`. */
  track?: { contentType: string; itemId?: string };
  /** Рядок над кнопками (маршрут: «Показувати нік», 2026-12-18). */
  extra?: ReactNode;
  className?: string;
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function ShareContent({
  url,
  onNativeShare,
  renderPng = svgToPngBlob,
  onDownload = saveBlob,
  svgFor,
  ready = true,
  previewAlt,
  shareText,
  fileStem = 'time2fest-stamp',
  track,
  extra,
  className,
}: ShareContentProps) {
  const t = useTranslations('share');
  const [ratio, setRatio] = useState<ShareRatio>('story');
  const [loaded, setLoaded] = useState<ShareRatio | null>(null);
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  useRegisterCoral();

  const svg = useMemo(() => svgFor(ratio), [ratio, svgFor]);
  const src = useMemo(() => svgDataUrl(svg), [svg]);
  const size = SHARE_SIZE[ratio];
  const generating = !ready || loaded !== ratio;

  const text = shareText;
  const waHref = `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;

  const shared = (method: string) => {
    const contentType = track?.contentType ?? fileStem;
    trackEvent('share', { method, content_type: contentType, item_id: track?.itemId });
    funnelShare(contentType);
  };

  const copy = async (fromNative = false) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      shared(fromNative ? 'copy_link_fallback' : 'copy_link');
    } catch {
      // буфер недоступний — посилання видно в рядку нижче, його можна виділити
    }
  };

  const nativeShare = async () => {
    const payload = { title: text, text, url };
    try {
      if (onNativeShare) await onNativeShare(payload);
      else if (typeof navigator.share === 'function') await navigator.share(payload);
      else {
        await copy(true);
        return;
      }
      shared('native');
    } catch {
      // людина закрила системне вікно — не помилка
    }
  };

  const download = async () => {
    setFailed(false);
    try {
      const blob = await renderPng(svg, size.w, size.h);
      onDownload(blob, `${fileStem}-${ratio === 'story' ? '9x16' : '1x1'}.png`);
      shared('download');
    } catch {
      setFailed(true);
    }
  };

  return (
    <div data-window="O-SHARE" className={cn('flex flex-col gap-4', className)}>
      <SegmentedControl
        label={t('ratioLabel')}
        options={[
          { value: 'story', label: t('ratioStory') },
          { value: 'square', label: t('ratioSquare') },
        ]}
        value={ratio}
        onValueChange={(v) => setRatio(v as ShareRatio)}
        className="self-start"
      />
      {/* Висота прев’ю стала: поки нова картинка декодується, браузер на мить показує замість неї текст `alt` —
          без фіксованої висоти блок «виростав», і кнопки нижче стрибали (правка власника 2026-11-01). */}
      <div className="relative h-48 self-start overflow-hidden" data-row="preview" data-ratio={ratio} aria-busy={generating}>
        {/* eslint-disable-next-line @next/next/no-img-element -- data-URL картка, оптимізація зображень не потрібна */}
        <img
          src={src}
          alt={previewAlt}
          width={size.w}
          height={size.h}
          onLoad={() => setLoaded(ratio)}
          onError={() => setLoaded(ratio)}
          className="h-48 w-auto rounded-md border border-border"
        />
        {generating ? <Skeleton variant="block" className="absolute inset-0 rounded-md" /> : null}
      </div>
      <p role="status" className="min-h-5 text-caption text-text-secondary" data-row="status">
        {generating ? t('generating') : copied ? t('copied') : ''}
      </p>
      {failed ? (
        <p role="alert" className="text-caption text-text" data-row="error">
          {t('downloadFailed')}
        </p>
      ) : null}
      {extra}
      <ul className="flex flex-col gap-2" data-row="actions">
        <li>
          <Button variant="coral" size="lg" iconLeft="share" className="w-full" onClick={nativeShare}>
            {t('system')}
          </Button>
        </li>
        <li>
          <Button variant="tonal" size="lg" className="w-full" asChild>
            <a href={waHref} target="_blank" rel="noopener noreferrer" onClick={() => shared('whatsapp')}>
              {t('whatsapp')}
            </a>
          </Button>
        </li>
        <li>
          <Button variant="tonal" size="lg" iconLeft={copied ? 'check' : undefined} className="w-full" onClick={() => void copy()}>
            {copied ? t('copied') : t('copy')}
          </Button>
        </li>
        <li>
          <Button variant="tonal" size="lg" iconLeft="arrow-down" className="w-full" disabled={!ready} onClick={download}>
            {t('download')}
          </Button>
        </li>
      </ul>
    </div>
  );
}

/** Картка штампа (сцена, печатка, форми «у країні») - окремим шматком, коли людина відкрила вікно. */
const StampShare = dynamic(() => import('./StampShare').then((m) => m.StampShare), { ssr: false, loading: () => <Skeleton variant="block" className="h-48 w-27 rounded-md" /> });

/** Вікно «Поділитися штампом» для `OverlayManager.open()` - одне для сторінки країни, головної, кімнати й паспорта. */
export function shareWindowSpec(stamps: readonly StampEntry[], title: string): OverlaySpec {
  return {
    id: SHARE_WINDOW_ID,
    kind: 'form',
    title,
    content: <StampShare eventIds={stamps.flatMap((s) => s.eventId ?? [])} />,
  };
}
