'use client';

/**
 * Частини «Профілю» кабінету, які бачить лише стрімер (SPEC-27): картинка замість аватара (квадрат по центру,
 * `lib/streamers/avatar`; без картинки - прапор) і поле посилання на канал. Форма й «Зберегти» одні на весь профіль -
 * `AccountProfile` (власник 2026-12-23). Причина помилки - біля свого поля.
 */
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { cn } from '@/components/primitives/cn';
import { Flag } from '@/components/primitives/Flag';
import { CHANNEL_URL_MAX } from '@/lib/api/contracts/streamers';
import { myStreamer } from '@/lib/api/hooks/streamers';
import type { ApiError } from '@/lib/api/result';
import { cropAvatar } from '@/lib/streamers/avatar';
import s from './account.module.css';
import p from './accountStreamer.module.css';

/** Пас для стрімера забрали, поки сторінка відкрита. */
export const notStreamer = (e: ApiError) => e.reason === 'not-streamer';

/** Прийшли до каналу за посиланням, а свій запис ще в дорозі чи не дійшов. */
export function StreamerWait({ failed }: { failed: boolean }) {
  const t = useTranslations('streamer.account');
  if (!failed)
    return (
      <p className={cn(s.hint, s.saveLine, p.wait)} role="status" data-block="streamer-wait" data-state="loading">
        <span className={s.spin} aria-hidden="true" />
        {t('loading')}
      </p>
    );
  return (
    <div className={p.wait} data-block="streamer-wait" data-state="failed">
      <p className={s.err} role="alert">
        {t('loadError')}
      </p>
      <button type="button" className={cn('t2f-focus t2f-transition', s.btn, s.line)} onClick={() => void myStreamer.refresh()}>
        {t('retry')}
      </button>
    </div>
  );
}

/** Кругла картинка на місці аватара; немає чи не відкрилась - прапор. */
export function StreamerPicture({ avatar, flag }: { avatar: string | null; flag: string }) {
  const t = useTranslations('streamer.account');
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <span className={s.streamerPicture} data-block="streamer-picture" data-shows={avatar && avatar !== broken ? 'picture' : 'flag'}>
      {avatar && avatar !== broken ? (
        // eslint-disable-next-line @next/next/no-img-element -- своя картинка зі своєї адреси, експорт без оптимізації
        <img src={avatar} alt={t('pictureAlt')} onError={() => setBroken(avatar)} />
      ) : (
        <Flag code={flag} decorative className={s.streamerFlag} />
      )}
    </span>
  );
}

/** Незбережена зміна картинки: нова (вже обрізана) або `null` - прибрати; `undefined` - не чіпали. */
export type PictureDraft = { image: Blob; url: string } | null | undefined;

export function pictureProblem(e: ApiError, t: ReturnType<typeof useTranslations<'streamer.account'>>): string {
  if (notStreamer(e)) return t('errNotStreamer');
  if (e.reason === 'avatar-type') return t('errType');
  if (e.reason === 'avatar-size') return t('errSize');
  return t('errPicture');
}

/** Вибрати, замінити чи прибрати картинку. Записує її «Зберегти» форми - як нік і прапор (власник 2026-12-24). */
export function PictureActions({ avatar, busy, refused, onChange }: { avatar: string | null; busy: boolean; refused: string | null; onChange: (draft: PictureDraft) => void }) {
  const t = useTranslations('streamer.account');
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [reading, setReading] = useState(false);
  const [unread, setUnread] = useState<string | null>(null);
  const error = unread ?? refused;

  const pick = async (file: File) => {
    setUnread(null);
    setReading(true);
    const cut = await cropAvatar(file);
    setReading(false);
    if (cut.ok) onChange({ image: cut.image, url: URL.createObjectURL(cut.image) });
    else setUnread(cut.issue === 'type' ? t('errType') : t('errSize'));
  };

  return (
    <div className={cn(s.streamerPictureText, p.picture)} data-block="streamer-picture-actions">
        <div className={s.label}>{t('picture')}</div>
        <div className={s.streamerActs}>
          <input
            ref={input}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            tabIndex={-1}
            aria-hidden="true"
            className="sr-only"
            data-row="streamer-file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              // Той самий файл можна вибрати ще раз.
              e.target.value = '';
              if (file) void pick(file);
            }}
          />
          <button
            type="button"
            aria-describedby={`${id}-hint`}
            aria-busy={reading || undefined}
            disabled={reading || busy}
            onClick={() => input.current?.click()}
            className={cn('t2f-focus t2f-transition', s.btn, s.line)}
            data-action="picture-upload"
          >
            {reading ? <span className={s.spin} aria-hidden="true" /> : null}
            {reading ? t('uploading') : avatar ? t('replace') : t('upload')}
          </button>
          {avatar ? (
            <button
              type="button"
              disabled={reading || busy}
              onClick={() => {
                setUnread(null);
                onChange(null);
              }}
              className={cn('t2f-focus t2f-transition', s.link)}
              data-action="picture-remove"
            >
              {t('remove')}
            </button>
          ) : null}
        </div>
        <p id={`${id}-hint`} className={error ? s.err : s.hint} aria-live="polite">
          {error ?? t('pictureHint')}
        </p>
    </div>
  );
}

/** Посилання на канал; порожнє теж приймаємо - каналу поки немає. */
export function ChannelLinkField({ value, error, onChange, onBlur }: { value: string; error: string | null; onChange: (value: string) => void; onBlur: () => void }) {
  const t = useTranslations('streamer.account');
  const id = useId();
  return (
    <div className={s.field}>
      <div className={s.fieldHead}>
        <label htmlFor={id} className={s.label}>
          {t('url')}
        </label>
      </div>
      <input
        id={id}
        value={value}
        type="url"
        inputMode="url"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={CHANNEL_URL_MAX}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-hint`}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        className="t2f-nk-input"
      />
      <p id={`${id}-hint`} className={error ? s.err : s.hint} aria-live="polite">
        {error ?? t('urlHint')}
      </p>
    </div>
  );
}
