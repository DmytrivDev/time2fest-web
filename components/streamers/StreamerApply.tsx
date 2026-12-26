'use client';

/**
 * Заявка на пас для стримера `/apply/` (рішення власника 2026-12-26): та сама сторінка, що запрошення `/streamer/<код>`, але
 * праворуч замість сертифіката й входу - форма. На телефоні форма перша: сюди приходять із реклами саме заради неї.
 * Пас за заявкою не видається сам: власник перевіряє канал і надсилає особисте посилання листом.
 */
import { useLocale, useTranslations } from 'next-intl';
import NextLink from 'next/link';
import { useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { Bold, BusyButton, ErrorLine, authStyles as a } from '@/components/auth/AuthParts';
import { useHydrated } from '@/components/auth/session';
import { StateCard } from '@/components/gift/GiftClaim';
import g from '@/components/gift/gift.module.css';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { TextField, type TextFieldProps } from '@/components/primitives/TextField';
import { APPLY_FIELDS, applyUtmOf, checkApply, type ApplyField, type ApplyFieldError, type ApplyInput } from '@/lib/api/contracts/streamers';
import { streamerActions } from '@/lib/api/hooks/streamers';
import { trackMetaStreamerLead } from '@/lib/analytics/metaPixel';
import { useSitePath } from '@/lib/auth/paths';
import type { Locale } from '@/i18n/locales';
import { withBasePath } from '@/lib/i18n/basePath';
import type { InviteMedia } from '@/lib/scene/inviteMedia';
import s from './invite.module.css';
import f from './apply.module.css';
import { InviteHero, InviteTiles } from './InviteAbout';
import { StreamerPerks } from './StreamerPerks';

const EMPTY: ApplyInput = { channel: '', name: '', channelName: '', email: '' };
type Errors = Partial<Record<ApplyField, ApplyFieldError>>;

/** Порядок на екрані; посилання на канал - перше, як у рекламному ролику. */
const FIELDS: readonly ({ key: ApplyField } & Pick<TextFieldProps, 'type' | 'inputMode' | 'autoComplete' | 'autoCapitalize' | 'maxLength'>)[] = [
  { key: 'channel', inputMode: 'url', autoComplete: 'off', autoCapitalize: 'none', maxLength: 1000 },
  { key: 'channelName', autoComplete: 'off', maxLength: 200 },
  { key: 'name', autoComplete: 'name', maxLength: 120 },
  { key: 'email', type: 'email', inputMode: 'email', autoComplete: 'email', maxLength: 254 },
];

const ERROR_KEY = {
  channel: { empty: 'errChannelEmpty', invalid: 'errChannelInvalid', long: 'errChannelInvalid' },
  channelName: { empty: 'errChannelName', invalid: 'errChannelName', long: 'errLong' },
  name: { empty: 'errName', invalid: 'errName', long: 'errLong' },
  email: { empty: 'errEmailEmpty', invalid: 'errEmailInvalid', long: 'errEmailInvalid' },
} as const satisfies Record<ApplyField, Record<ApplyFieldError, string>>;

export function StreamerApply({ media }: { media?: InviteMedia }) {
  const t = useTranslations('streamer.apply');
  const te = useTranslations('auth.email');
  const locale = useLocale() as Locale;
  const path = useSitePath();
  const hydrated = useHydrated();
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<'errFailed' | 'errLimited' | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [trap, setTrap] = useState('');
  const inputs = useRef<Partial<Record<ApplyField, HTMLInputElement | null>>>({});

  const show = (next: Errors) => {
    setErrors(next);
    const first = FIELDS.find(({ key }) => next[key]);
    if (first) inputs.current[first.key]?.focus();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setFailure(null);
    const checked = checkApply(values);
    if (!checked.ok) return show(checked.errors);
    setErrors({});
    setBusy(true);
    // Мітки реклами - лише з адреси сторінки: у браузері нічого не зберігаємо.
    const utm = applyUtmOf(window.location.search);
    const res = await streamerActions.apply({ ...values, locale, trap, ...(utm ? { utm } : {}) });
    setBusy(false);
    if (res.ok) {
      trackMetaStreamerLead();
      return setSentTo(checked.value.email);
    }
    const field = APPLY_FIELDS.find((k) => k === res.error.reason);
    if (field) return show({ [field]: 'invalid' });
    setFailure(res.error.code === 'rate_limited' ? 'errLimited' : 'errFailed');
  };

  return (
    <main id="content" tabIndex={-1} className={cn(s.page, 'focus:outline-none')} data-page="S-APPLY" data-first="card">
      <InviteHero media={media} />
      <div className={s.side}>
        {sentTo !== null ? (
          <StateCard icon="tick" title={t('sentTitle')} text={t.rich('sentText', { email: sentTo, b: Bold })} data="apply-sent">
            <p className={g.claimText} style={{ textWrap: 'pretty' }}>{t('sentHint')}</p>
            <NextLink href={path('home')} className={cn('t2f-focus', a.btn, a.coral)} style={{ marginTop: '1.25rem' }} data-action="home">
              {t('toHome')}
            </NextLink>
          </StateCard>
        ) : (
          <div className={cn(g.claimCard, g.claimFest)} style={{ '--gift-bg': `url(${withBasePath('/gift/card-bg.webp')})` } as CSSProperties}>
            <span className={g.claimEyebrow}>
              <Icon name="party" size={16} />
              {t('eyebrow')}
            </span>
            <h1 className={cn(g.claimTitle, f.title)}>{t('title')}</h1>
            <p className={cn(g.claimFrom, f.lead)}>{t('lead')}</p>
            {/* `method="post"` і тип кнопки до оживлення сторінки: пошта не має потрапити в адресу, якщо натиснули зарано. */}
            <form method="post" className={f.form} onSubmit={(e) => void submit(e)} noValidate aria-label={t('formLabel')} data-form="apply">
              {FIELDS.map(({ key, ...field }) => {
                const error = errors[key];
                return (
                  <TextField
                    key={key}
                    ref={(el) => {
                      inputs.current[key] = el;
                    }}
                    {...field}
                    name={key}
                    label={key === 'email' ? te('label') : t(key)}
                    required
                    spellCheck={false}
                    placeholder={key === 'channel' ? t('channelPlaceholder') : key === 'email' ? te('placeholder') : undefined}
                    hint={key === 'channel' ? t('channelHint') : undefined}
                    value={values[key]}
                    onChange={(e) => {
                      setValues((v) => ({ ...v, [key]: e.target.value }));
                      if (error) setErrors((x) => ({ ...x, [key]: undefined }));
                    }}
                    error={error ? t(ERROR_KEY[key][error]) : undefined}
                  />
                );
              })}
              {/* Поле-пастка для скриптів: поза екраном, без фокуса, приховане від зчитувачів. */}
              <div className={f.trap} aria-hidden="true">
                <input type="text" name="t2f_topic" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
              </div>
              {failure ? <ErrorLine mt={0}>{t(failure)}</ErrorLine> : null}
              <BusyButton type={hydrated ? 'submit' : 'button'} busy={busy} busyLabel={t('sending')} tone="coral" action="apply">
                {t('submit')}
              </BusyButton>
              <p className={cn(a.age, f.privacy)}>
                {t.rich('privacy', {
                  link: (c) => (
                    <NextLink href={path('privacy')} target="_blank" className="t2f-focus">
                      {c}
                    </NextLink>
                  ),
                })}
              </p>
            </form>
            <h2 className={f.perksTitle}>{t('perksTitle')}</h2>
            <StreamerPerks />
          </div>
        )}
      </div>
      <InviteTiles media={media} />
    </main>
  );
}
