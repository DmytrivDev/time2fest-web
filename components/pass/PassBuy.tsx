'use client';

/**
 * Оформлення Новорічного пасу — тіло картки на сторінці (`S-PASS · …`) і у вікні під трансляцією (`O-PASS-BUY · …`).
 * Стани (дошки v100, правки v102; з 2026-12-02 — SPEC-19): без входу — кроки входу в самій картці (Google або пошта → код із
 * 6 цифр, `useAuthFlow`; без згод і «Оплатити»), увійшов — без email («Оформлюємо на акаунт … · Не ти?»), «Відкриваємо оплату…» (і поки сервіс приймає замовлення),
 * «Не вдалося відкрити оплату» (мережа, оплату вимкнено), «Чекаємо підтвердження оплати», «Оплата не пройшла», «Час на
 * оплату минув», «Пас активний — свято на повну!», «Твій пас уже діє». Гість, що оплатив без входу раніше (SPEC-17), має пас на цьому
 * пристрої; «Увійти кодом» переносить його в акаунт (рішення власника 2026-11-13) — лише раз, в перший акаунт на пристрої;
 * увійшли тут в інший акаунт — пас працює на пристрої, і так і сказано (рішення 2026-11-14). Логіку тримає `stores/pass`.
 * Кнопка після оплати: на сторінці — «Повернутися на головну»; у вікні (воно поруч із трансляцією) — «Дивитися далі»:
 * закриває вікно, і права колонка стає такою, як була (чат чи нічого) — правка власника 2026-10-30.
 */
import { formatUsd } from '@/lib/offers/format';
import { useSitePrices } from '@/lib/api/hooks/site';
import { useNow } from '@/lib/time/TimeProvider';
import { PASS_AFTER, PASS_PROMOTED, saleOpenAt } from '@/lib/pass/sale';
import { useSitePath } from '@/lib/auth/paths';
import { inSiteLocale } from '@/lib/i18n/siteLocale';
import { useTranslations } from 'next-intl';
import NextLink from 'next/link';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AgeLine, Bold, BusyButton, EmailField, ErrorLine, GoogleButton, Separator, authStyles as a } from '@/components/auth/AuthParts';
import { AuthSteps } from '@/components/auth/AuthSteps';
import { useAuthFlow, type AuthStep } from '@/components/auth/useAuthFlow';
import { PassRefundedPlaque } from '@/components/account/PassRefundedPlaque';
import { Checkbox } from '@/components/primitives/Checkbox';
import { Icon } from '@/components/primitives/Icon';
import { useHydrated } from '@/components/auth/session';
import { cn } from '@/components/primitives/cn';
import { Flag } from '@/components/primitives/Flag';
import { useMyStreamer, useStreamerProduct } from '@/lib/api/hooks/streamers';
import { authCodeError } from '@/lib/api/contracts/auth';
import { authActions, useHasPass, usePassNight, useProfile, useSession } from '@/lib/api/hooks/auth';
import { formatClock } from '@/lib/i18n/time';
import { usePassBuyLinks } from '@/lib/pass/buyLinks';
import { usePassStore } from '@/stores/pass';
import { GiftChoice, GiftFields } from '@/components/gift/GiftChoice';
import { GiftReady } from '@/components/gift/GiftReady';
import { usePassColumn } from '@/components/gift/GiftNotice';
import { StreamerPerks } from '@/components/streamers/StreamerPerks';
import { usePassOffer } from '@/components/streamers/usePassOffer';
import { useChannelLink } from '@/components/streamers/useStreamerSection';
import s from './pass.module.css';
import pc from './passCard.module.css';
import st from './streamerTicket.module.css';
import { withBasePath } from '@/lib/i18n/basePath';

export type PassBuyVariant = 'page' | 'stream';

export type PassView = 'guest' | 'signed' | 'opening' | 'pending' | 'failed' | 'startFailed' | 'expired' | 'success' | 'active' | 'giftReady';

/** Що показати зараз: з пасом — «уже діє» (крім щойно оплаченого), далі — етап оплати, далі — хто людина. */
export function usePassView(): PassView {
  const hydrated = useHydrated();
  const phase = usePassStore((st) => st.phase);
  const mode = usePassStore((st) => st.mode);
  const hasPass = useHasPass();
  const { streamer } = useMyStreamer();
  const user = (useSession().session?.user ?? null);
  if (!hydrated) return 'guest';
  if (phase === 'success') return 'success';
  // Подарунок (SPEC-26): оплачено — посилання й сертифікат; з власним пасом можна купити пас другові.
  if (phase === 'giftReady') return 'giftReady';
  // Пас для стрімера (SPEC-27) купує й той, хто вже має Новорічний; «уже діє» - лише в того, хто вже стрімер.
  if (mode === 'streamer' ? !!streamer : mode === 'self' && (hasPass || !!streamer)) return 'active';
  if (phase === 'opening' || phase === 'pending' || phase === 'failed' || phase === 'startFailed' || phase === 'expired') return phase;
  return user ? 'signed' : 'guest';
}

export interface PassBuyProps {
  variant: PassBuyVariant;
  /** Вікно: «Дивитися далі» — закрити вікно. */
  onDone?: () => void;
}

/** На сторінці картка тримає крок 6 px між рядками (як на дошці), у вікні — без нього. */
const col = (variant: PassBuyVariant) => cn(s.body, variant === 'page' ? 'flex flex-col gap-1.5' : 'flex flex-col');

function Head({ signed }: { signed: boolean }) {
  const { price } = usePassOffer();
  const t = useTranslations('pass.buy');
  const ts = useTranslations('streamer.buy');
  const streamer = usePassStore((st) => st.mode === 'streamer');
  const tg = useTranslations('gift.form');
  const gift = usePassStore((st) => st.mode === 'gift');
  // Покупець повернувся з листа (`/pass/?gift=<id>`) без входу: підтвердити пошту, щоб відкрити свій подарунок.
  const opening = usePassStore((st) => st.phase === 'giftReady' || (st.phase === 'google' && !!st.giftId));
  return (
    <>
      <div className={s.head}>
        <span className={s.eyebrow}>
          <Icon name="ticket" size={16} />
          {t('eyebrow')}
        </span>
        <span className={s.headPrice}>{price}</span>
      </div>
      <h3 className={s.h3}>{streamer ? (signed ? ts('titleSigned') : ts('titleGuest')) : gift ? (signed ? tg('giftMore') : opening ? tg('openTitle') : tg('guestTitle')) : signed ? t('titleSigned') : t('titleGuest')}</h3>
    </>
  );
}

/** «Надіслати код» на пошту: «Надсилаємо…», помилка рядком; надіслано (чи код щойно йшов) — крок «Введи код». */
function useSendCode(email: string, onSent: () => void) {
  const t = useTranslations('auth.code');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReactNode>(null);
  const send = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const now = Date.now();
    const res = await authActions.requestCode(email, 'signin');
    setBusy(false);
    if (res.ok) return onSent();
    const kind = authCodeError(res.error);
    if (kind === 'cooldown') return onSent();
    if (kind === 'rate-limited') setError(t.rich('sendFailedLimited', { time: formatClock(now + (res.error.retryAfterMs ?? 0)), b: Bold }));
    else if (kind === 'unavailable') setError(t('sendFailedUnavailable'));
    else setError(t('sendFailedNetwork'));
  };
  return { busy, error, send };
}

/**
 * Пас на цьому пристрої (гість оплатив без входу чи пас за тост $10): де він живе й «Увійти кодом» (код на пошту з
 * оплати). Пас іде до першого акаунта, в який ввійдуть на пристрої (рішення власника 2026-11-15) — і буде на всіх пристроях.
 */
export function DeviceSignIn({ email, onCodeSent }: { email: string; onCodeSent: () => void }) {
  const t = useTranslations('pass.buy');
  return (
    <div className={s.deviceNote} data-row="device-pass" data-device-pass="guest">
      <p className={cn(s.note, s.noteSm)} style={{ marginTop: 0 }}>
        <Icon name="user" size={18} />
        <span>{t('deviceNote')}</span>
      </p>
      <SendCodeButton email={email} onSent={onCodeSent} />
    </div>
  );
}

/** «Увійти кодом» на пошту з оплати («Надсилаємо…», помилка рядком) — пас на пристрої (вікно пасу, подарунок тосту). */
export function SendCodeButton({ email, onSent }: { email: string; onSent: () => void }) {
  const t = useTranslations('pass.buy');
  const code = useSendCode(email, onSent);
  return (
    <>
      <BusyButton type="button" busy={code.busy} busyLabel={t('sending')} tone="ghost" onClick={code.send} action="device-sign-in">
        <Icon name="envelope" size={18} />
        {t('deviceSignIn')}
      </BusyButton>
      {code.error ? <ErrorLine mt={4}>{code.error}</ErrorLine> : null}
    </>
  );
}

/** Дрібний текст під кнопкою оплати (v102): по лівому краю, замок на рівні першого рядка; згода — другим абзацом поруч. */
function LockLine({ stream, consent }: { stream: boolean; consent?: boolean }) {
  const t = useTranslations('pass.buy');
  const links = usePassBuyLinks();
  return (
    <div className={s.lockLine} data-row="fine-print">
      <span aria-hidden="true" className={s.lockIcon}>
        <Icon name="lock-tall" size={14} />
      </span>
      <p>{stream ? t('payNoteStream') : t('payNote')}</p>
      {consent ? (
        <p className={s.consent}>
          {t.rich('consentNote', {
            terms: (c) => (
              <a href={withBasePath(links.terms)} target="_blank" rel="noopener" className="t2f-focus">
                {c}
              </a>
            ),
            refunds: (c) => (
              <NextLink href={links.refunds} className="t2f-focus">
                {c}
              </NextLink>
            ),
          })}
        </p>
      ) : null}
    </div>
  );
}

function Spinner({ size = 20, big }: { size?: number; big?: boolean }) {
  return big ? (
    <svg className={s.spinner} width="3rem" height="3rem" viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <circle cx="24" cy="24" r="20" stroke="var(--color-border)" strokeWidth="4" />
      <path d="M24 4a20 20 0 0 1 20 20" stroke="var(--color-highlight)" strokeWidth="4" strokeLinecap="round" />
    </svg>
  ) : (
    <svg className={s.spinner} width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <circle cx="24" cy="24" r="19" stroke="rgba(255,255,255,0.3)" strokeWidth="5" />
      <path d="M24 5a19 19 0 0 1 19 19" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

/** «Оформлюємо на акаунт …» — той, хто увійшов, email не вводить. */
function AccountRow({ email, note, label, mt = 16, notYou }: { email: string; note: string; label?: string; mt?: number; notYou?: () => void }) {
  const t = useTranslations('pass.buy');
  const nick = useProfile()?.nick ?? undefined;
  return (
    <>
      <div className={s.account} style={{ marginTop: `${mt / 16}rem` }} data-row="account">
        <span aria-hidden="true" className={s.avatar}>
          {(nick?.trim() || email).charAt(0).toUpperCase()}
        </span>
        <span className={s.accountText}>
          <span className={s.accountLabel}>{label ?? t('accountFor')}</span>
          <span className={s.emailLine}>
            <span className={s.accountEmail} title={email}>
              {email}
            </span>
            {/* «Не ти?» — у рядку з поштою, по центру з нею (власник 2026-11-08). */}
            {notYou ? (
              <button type="button" className={cn('t2f-focus', s.notYou)} onClick={notYou}>
                {t('notYou')}
              </button>
            ) : null}
          </span>
        </span>
      </div>
      <p className={a.hint}>{note}</p>
    </>
  );
}

/** «Ціну оновлено» після `price-changed` (AC-51): нова ціна вже у кнопці, повторного старту сам не роблю. */
function PriceChangedNote() {
  const t = useTranslations('pass.buy');
  const changed = usePassStore((st) => st.priceChanged);
  const { price } = usePassOffer();
  if (!changed || !price) return null;
  return (
    <p role="status" className={a.hint} style={{ marginTop: '0.5rem' }} data-row="price-changed">
      {t('priceChanged', { price })}
    </p>
  );
}

/** Форма бачить версію ціни зі знімка `site` і кладе її в оформлення (без неї «Оплатити» не активна, AC-51). */
function useSyncPriceVersion(): void {
  const { version } = usePassOffer();
  const stored = usePassStore((st) => st.priceVersion);
  useEffect(() => {
    if (version !== stored) usePassStore.getState().setPriceVersion(version);
  }, [version, stored]);
}

/** Усе потрібне для оплати: обидві галочки й версія ціни. */
function usePayReady(): boolean {
  const { age18, immediateSupply } = usePassStore((st) => st.consent);
  const version = usePassStore((st) => st.priceVersion);
  return age18 && immediateSupply && version !== undefined;
}

/**
 * Дві обов’язкові галочки перед оплатою (AC-50): вік 18+ і негайне надання; дослівно як у Умовах 3.2 / 5.4a.
 * `onlyIfNeeded` — у формах «Спробувати ще»: якщо згоди вже дано, галочки не повторюємо.
 */
function ConsentChecks({ onlyIfNeeded, mt = 14 }: { onlyIfNeeded?: boolean; mt?: number }) {
  const t = useTranslations('pass.buy');
  const id = useId();
  const consent = usePassStore((st) => st.consent);
  const accepted = consent.age18 && consent.immediateSupply;
  if (onlyIfNeeded && accepted) return null;
  const hintId = `${id}-needed`;
  return (
    <div role="group" aria-label={t('consentGroup')} className={s.checks} style={{ marginTop: `${mt / 16}rem` }} data-row="consent">
      <Checkbox
        id={`${id}-age`}
        required
        aria-describedby={hintId}
        checked={consent.age18}
        onCheckedChange={(v) => usePassStore.getState().setConsent({ age18: v === true })}
        label={t('consentAge')}
        data-consent="age18"
      />
      <Checkbox
        id={`${id}-supply`}
        required
        aria-describedby={hintId}
        checked={consent.immediateSupply}
        onCheckedChange={(v) => usePassStore.getState().setConsent({ immediateSupply: v === true })}
        label={t('consentImmediate')}
        data-consent="immediate-supply"
      />
      <p id={hintId} className={s.checksNeeded} hidden={accepted}>
        {t('consentNeeded')}
      </p>
    </div>
  );
}

/** Напис кнопки оплати: «Оформити пас - $7», для стрімера - його назва й ціна (без ціни, поки вона в дорозі). */
function usePayLabel(retry = false): string {
  const t = useTranslations('pass.buy');
  const ts = useTranslations('streamer.buy');
  const streamer = usePassStore((st) => st.mode === 'streamer');
  const { price } = usePassOffer();
  if (price === undefined) return ts('priceWait');
  const key = retry ? 'retry' : 'pay';
  return streamer ? ts(key, { price }) : t(key, { price });
}

function PayButton({ busy, disabled, mt = 16, label }: { busy: boolean; disabled?: boolean; mt?: number; label?: string }) {
  const pay = usePayLabel();
  const t = useTranslations('pass.buy');
  const ready = usePayReady();
  useSyncPriceVersion();
  if (disabled || (!ready && !busy)) {
    return (
      <button type="button" aria-disabled="true" className={cn('t2f-focus', a.btn, a.disabled)} style={{ marginTop: `${mt / 16}rem` }} onClick={(e) => e.preventDefault()}>
        {label ?? pay}
      </button>
    );
  }
  return (
    <button
      type="submit"
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      className={cn('t2f-focus', a.btn, a.coral)}
      style={{ marginTop: `${mt / 16}rem`, ...(busy ? { background: '#A8333A', color: 'rgba(255,255,255,0.85)' } : null) }}
      data-action="pay"
    >
      {busy ? <Spinner /> : null}
      {busy ? t('opening') : (label ?? pay)}
    </button>
  );
}

/** Рядок службових посилань: «Допомога» — `/help/`, умови й повернення — `/payments/` (сторінки є з 2026-11-07). */
function LinkRow({ items, mt = 8 }: { items: { label: string; to: 'help' | 'refunds' }[]; mt?: number }) {
  const links = usePassBuyLinks();
  const shown = items.flatMap(({ label, to }) => (links[to] === null ? [] : [{ label, href: links[to] }]));
  if (!shown.length) return null;
  return (
    <div className={s.linkRow} style={{ marginTop: `${mt / 16}rem` }}>
      {shown.map(({ label, href }) => (
        <NextLink key={label} href={href} className="t2f-focus">
          {label}
        </NextLink>
      ))}
    </div>
  );
}

const noop = () => undefined;

/**
 * Без входу: кроки входу в самій картці (рішення власника 2026-12-02) — Google (повернення на цю сторінку) або пошта → код
 * із 6 цифр (`useAuthFlow`, механізм SPEC-10), ті самі частини, що й у вході; згод і «Оплатити» тут немає. Щойно сесія
 * з’являється, `PassBuy` показує форму того, хто увійшов (без перезавантаження).
 */
function SignInCard({ variant, initialStep, initialEmail }: { variant: PassBuyVariant; initialStep?: AuthStep; initialEmail?: string }) {
  const au = useTranslations('auth');
  const stream = variant === 'stream';
  const flow = useAuthFlow({ mode: 'signin', initialStep, initialEmail, onSignedIn: noop });
  const tg = useTranslations('gift.form');
  const giftMode = usePassStore((st) => st.mode === 'gift');
  const google = usePassStore((st) => st.phase === 'google');
  const googleFailed = usePassStore((st) => st.googleFailed);
  // SPEC-26 (уточнення 19.12): для подарунка це «підтвердити пошту для чека й посилання», а не вхід; з листа — відкрити свій подарунок.
  const opening = usePassStore((st) => st.phase === 'giftReady' || (st.phase === 'google' && !!st.giftId));
  if (flow.step.kind === 'welcome') return null;
  if (flow.step.kind !== 'form') {
    return (
      <div className={cn(col(variant), pc.steps)} data-row="card-sign-in" data-step={flow.step.kind}>
        <AuthSteps flow={flow} variant="stream" onExit={() => flow.setStep({ kind: 'form' })} confirmEmail={giftMode || opening} />
      </div>
    );
  }
  const emailError = flow.emailIssue ? au(`email.${flow.emailIssue}`) : null;
  return (
    <form
      noValidate
      className={col(variant)}
      data-row="card-sign-in"
      data-step="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!flow.sending) flow.submitEmail();
      }}
    >
      {!stream ? <Head signed={false} /> : null}
      <AfterNote />
      {opening ? null : <GiftChoice />}
      {giftMode || opening ? (
        <p className={a.hint} style={{ marginTop: '0.25rem' }} data-row="gift-guest-note">
          {opening ? tg('openNote') : tg('guestNote')}
        </p>
      ) : null}
      <GoogleButton
        label={google ? au('google.title') : au('signin.google')}
        onClick={() => !google && usePassStore.getState().startGoogle()}
        className={stream ? a.mt12 : a.mt20}
      />
      {googleFailed ? <ErrorLine mt={8}>{au('google.failed')}</ErrorLine> : null}
      <Separator label={au('signin.orEmail')} margin={stream ? '14px 0' : '16px 0'} />
      <EmailField
        value={flow.email}
        onChange={flow.setEmail}
        hint={stream ? au('email.hintStream') : au('email.hint')}
        error={emailError}
        readOnly={flow.sending}
      />
      <BusyButton busy={flow.sending} busyLabel={au('sending')} tone="coral" className={a.mt16} action="send-code">
        {au('email.submit')}
      </BusyButton>
      {flow.sendFailed ? <ErrorLine mt={12}>{au('code.sendFailedNetwork')}</ErrorLine> : null}
      {flow.offlinePending ? (
        <p role="status" className={a.hint} style={{ marginTop: '0.75rem' }}>
          {au('unavailable.offline')}
        </p>
      ) : null}
      <AgeLine mode="signin" mt={8} gift={giftMode || opening} />
    </form>
  );
}

/** Той, хто увійшов: акаунт замість email. */
function SignedForm({ variant }: { variant: PassBuyVariant }) {
  const t = useTranslations('pass.buy');
  const stream = variant === 'stream';
  const email = (useSession().session?.user?.email ?? '');
  const tg = useTranslations('gift.form');
  const ts = useTranslations('streamer.buy');
  const { price } = usePassOffer();
  const flow = usePassStore();
  const busy = flow.phase === 'opening' || flow.starting;
  const giftMode = flow.mode === 'gift';
  const streamerMode = flow.mode === 'streamer';
  return (
    <form
      noValidate
      className={col(variant)}
      data-mode={flow.mode}
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) flow.pay();
      }}
    >
      {!stream ? <Head signed /> : null}
      <AfterNote />
      <GiftChoice />
      {giftMode ? <GiftFields /> : null}
      <AccountRow
        email={email}
        note={giftMode ? tg('accountNote') : streamerMode ? ts('accountNote') : t('accountNote')}
        label={giftMode ? tg('emailFor') : undefined}
        mt={stream ? 14 : 20}
        notYou={() => {
          void authActions.signOut();
          flow.reset();
        }}
      />
      <ConsentChecks mt={stream ? 14 : 16} />
      <PriceChangedNote />
      <PayButton busy={busy} mt={stream ? 14 : 16} label={giftMode && price ? tg('pay', { price }) : undefined} />
      {busy ? (
        <p role="status" className={cn(a.hint, a.center)} style={{ marginTop: '0.5rem' }}>
          {t('openingNote')}
        </p>
      ) : (
        <LockLine stream={stream} consent />
      )}
    </form>
  );
}

function Pending({ variant, onDone }: { variant: PassBuyVariant; onDone?: () => void }) {
  const t = useTranslations('pass.buy');
  const email = useSession().session?.user?.email ?? '';
  // Пішли з Creem без оплати (власник 2026-12-19): повернутися на ту саму сторінку оплати чи скасувати — знову форма.
  const checkoutUrl = usePassStore((st) => st.checkoutUrl);
  return (
    <div className={col(variant)} data-phase="pending">
      <div role="status" aria-live="polite" className={s.status}>
        <Spinner big />
        <h3 className={s.statusTitle}>{t('pendingTitle')}</h3>
        <p className={s.statusText}>{t('pendingText')}</p>
      </div>
      <p className={s.note}>
        <Icon name="envelope" size={18} />
        <span>{t.rich('pendingNote', { email, b: Bold })}</span>
      </p>
      <p className={cn(a.hint, a.center)} style={{ marginTop: '1rem' }} data-row="pending-left">
        {t('pendingLeft')}
      </p>
      {checkoutUrl ? (
        <a href={checkoutUrl} className={cn('t2f-focus', a.btn, a.coral)} style={{ marginTop: '0.5rem' }} data-action="back-to-pay">
          {t('pendingBack')}
        </a>
      ) : null}
      <button
        type="button"
        className={cn('t2f-focus', a.btn, a.ghost)}
        style={{ marginTop: '0.5rem' }}
        onClick={() => void usePassStore.getState().cancel()}
        data-action="cancel-pay"
      >
        {t('pendingCancel')}
      </button>
      <DoneButton variant={variant} onDone={onDone} ghost mt={8} />
      <LinkRow items={[{ label: t('payHelp'), to: 'help' }]} mt={4} />
    </div>
  );
}

function Failed() {
  const retry = usePayLabel(true);
  const t = useTranslations('pass.buy');
  const user = (useSession().session?.user ?? null);
  const flow = usePassStore();
  const email = user?.email ?? '';
  return (
    <form
      noValidate
      className={cn(s.body, 'flex flex-col gap-1.5')}
      data-phase="failed"
      onSubmit={(e) => {
        e.preventDefault();
        flow.pay();
      }}
    >
      <span aria-hidden="true" className={s.failBadge}>
        <Icon name="alert-bold" size={24} />
      </span>
      <h3 role="alert" className={s.failTitle}>
        {t('failedTitle')}
      </h3>
      <p className={s.text}>{t('failedText')}</p>
      <AccountRow email={email} note={t('failedAccount')} />
      <ConsentChecks onlyIfNeeded />
      <PayButton busy={false} label={retry} />
      <LinkRow items={[{ label: t('payHelp'), to: 'help' }, { label: t('refunds'), to: 'refunds' }]} mt={4} />
    </form>
  );
}

/** Старт оплати не вдався (мережа, оплату вимкнено): гроші не списано, «Спробувати ще». */
function StartFailed() {
  const retry = usePayLabel(true);
  const t = useTranslations('pass.buy');
  const flow = usePassStore();
  return (
    <form
      noValidate
      className={cn(s.body, 'flex flex-col gap-1.5')}
      data-phase="start-failed"
      onSubmit={(e) => {
        e.preventDefault();
        flow.pay();
      }}
    >
      <span aria-hidden="true" className={s.failBadge}>
        <Icon name="alert-bold" size={24} />
      </span>
      <h3 role="alert" className={s.failTitle}>
        {t('startFailedTitle')}
      </h3>
      <p className={s.text}>{flow.startError === 'unavailable' ? t('startUnavailableText') : t('startFailedText')}</p>
      <ConsentChecks onlyIfNeeded />
      <PayButton busy={flow.starting || flow.phase === 'opening'} label={retry} />
      <LinkRow items={[{ label: t('payHelp'), to: 'help' }]} mt={4} />
    </form>
  );
}

/** Замовлення закрилось неоплаченим (час на оплату минув): «Оформити заново» — до форми з тим самим введеним. */
function Expired() {
  const t = useTranslations('pass.buy');
  return (
    <div className={cn(s.body, 'flex flex-col gap-1.5')} data-phase="expired">
      <span aria-hidden="true" className={s.failBadge}>
        <Icon name="clock-wide" size={24} />
      </span>
      <h3 role="alert" className={s.failTitle}>
        {t('expiredTitle')}
      </h3>
      <p className={s.text}>{t('expiredText')}</p>
      <button type="button" className={cn('t2f-focus', a.btn, a.coral)} style={{ marginTop: '1rem' }} onClick={() => usePassStore.setState({ phase: 'form' })} data-action="again">
        {t('again')}
      </button>
      <LinkRow items={[{ label: t('payHelp'), to: 'help' }]} mt={4} />
    </div>
  );
}

/** Сторінка: «Повернутися на головну»; вікно: «Дивитися далі» (закриває вікно). */
function DoneButton({ variant, onDone, ghost, mt, homeLabel }: { variant: PassBuyVariant; onDone?: () => void; ghost?: boolean; mt: number; homeLabel?: string }) {
  const t = useTranslations('pass.buy');
  const links = usePassBuyLinks();
  const cls = cn('t2f-focus', a.btn, ghost ? a.ghost : a.coral);
  if (variant === 'stream') {
    return (
      <button type="button" className={cls} style={{ marginTop: `${mt / 16}rem` }} onClick={onDone} data-action="done">
        {t('watch')}
      </button>
    );
  }
  return (
    <NextLink href={links.home} className={cls} style={{ marginTop: `${mt / 16}rem` }} data-action="done">
      {homeLabel ?? t('home')}
    </NextLink>
  );
}

/** Після свята: усе, що дає пас, - на сторінці «Мої подарунки» (власник 2027-01-01). */
function GiftsButton({ variant, mt }: { variant: PassBuyVariant; mt: number }) {
  const t = useTranslations('myGifts.pass');
  const path = useSitePath();
  if (!PASS_AFTER || variant !== 'page') return null;
  return (
    <NextLink href={path('gifts')} className={cn('t2f-focus', a.btn, a.coral)} style={{ marginTop: `${mt / 16}rem` }} data-action="to-gifts">
      {t('open')}
    </NextLink>
  );
}

/** Вікно: «Детальніше про пас» під «Дивитися далі» — сторінка пасу (вікно закривається). */
function MoreButton({ onDone }: { onDone?: () => void }) {
  const t = useTranslations('pass.buy');
  const links = usePassBuyLinks();
  return (
    <NextLink href={links.pass} className={cn('t2f-focus', a.btn, a.ghost)} style={{ marginTop: '0.5rem' }} onClick={() => onDone?.()} data-action="more">
      {t('more')}
    </NextLink>
  );
}

const CONFETTI = (
  <svg aria-hidden="true" className={s.confetti} viewBox="0 0 400 60" preserveAspectRatio="xMidYMid slice">
    <rect x="250" y="16" width="5" height="9" rx="1" fill="#F94A51" transform="rotate(25 252 20)" />
    <rect x="300" y="8" width="4" height="8" rx="1" fill="#FCE286" transform="rotate(-30 302 12)" />
    <circle cx="338" cy="30" r="2.2" fill="#ECECEF" />
    <rect x="368" y="20" width="5" height="8" rx="1" fill="#FCE286" transform="rotate(60 370 24)" />
    <path d="M220 12 l2 -6 l2 6 l6 2 l-6 2 l-2 6 l-2 -6 l-6 -2 Z" fill="#FCE286" />
  </svg>
);

function Success({ variant, onDone, onCodeSent }: { variant: PassBuyVariant; onDone?: () => void; onCodeSent: () => void }) {
  const t = useTranslations('pass.buy');
  const ts = useTranslations('streamer.buy');
  const streamer = usePassStore((st) => st.mode === 'streamer');
  const channel = useChannelLink(true);
  const session = useSession().session;
  // Пас лише на цьому пристрої (гість) — пояснення й «Увійти кодом» замість «Ти вже увійшов».
  const devicePass = session?.passOn === 'device' ? session.devicePass : null;
  const email = session?.user?.email ?? devicePass?.email ?? '';
  const profile = useProfile();
  const nick = profile?.nick ?? undefined;
  const flagCode = profile?.flagCode ?? profile?.detectedFlag ?? 'earth';
  // Ім’я на квитку — лише нік (профіль: у гостя — чат-нік); з пошти ім’я не вигадуємо.
  const name = nick?.trim() ?? '';
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  const tg = useTranslations('myGifts');
  const works: { icon: 'ticket' | 'calendar-time' | 'filter'; key: string }[] = [
    { icon: 'ticket', key: 'worksBadge' },
    // Графік і тихий режим - на саме свято; після нього головне - подарунки.
    ...(PASS_AFTER
      ? []
      : ([
          { icon: 'calendar-time', key: 'worksSchedule' },
          { icon: 'filter', key: 'worksQuiet' },
        ] as const)),
  ];
  return (
    <div className={col(variant)} data-phase="success">
      <div className={s.success}>
        {CONFETTI}
        <span role="status" className={s.successStatus}>
          <Icon name="tick" size={16} />
          {t('successStatus')}
        </span>
        <h3 ref={ref} tabIndex={-1} className={cn(s.successTitle, 'focus:outline-none')}>
          {streamer ? ts('successTitle') : PASS_AFTER ? tg('title') : t('successTitle')}
        </h3>
      </div>
      <div role="img" aria-label={streamer ? (name ? ts('ticketLabel', { name }) : ts('ticketLabelNoName')) : name ? t('ticketLabel', { name }) : t('ticketLabelNoName')} className={s.ticket}>
        <div className={cn(s.ticketMain, streamer && st.main)}>
          <span className={s.ticketBrand}>{t('ticketBrand')}</span>
          <span className={s.ticketName}>{streamer ? ts('ticketName') : t('ticketName')}</span>
          {name && (
            <span className={s.ticketWho}>
              <Flag code={flagCode} size="xs" decorative />
              <span>{name}</span>
            </span>
          )}
        </div>
        <div aria-hidden="true" className={s.ticketStub}>
          <span className={s.ticketStar}>{streamer ? <Icon name="broadcast" size={32} /> : '★'}</span>
          <span className={s.ticketSeason}>{t('ticketSeason')}</span>
          <span className={s.ticketYear}>2026/27</span>
        </div>
      </div>
      {streamer ? <StreamerPerks /> : null}
      <ul className={s.works} hidden={streamer}>
        {works.map((w) => (
          <li key={w.key}>
            <span aria-hidden="true" className={cn(s.dot, s.dot28)}>
              <Icon name={w.icon} size={15} />
            </span>
            {t(w.key)}
          </li>
        ))}
      </ul>
      {streamer ? (
        <>
          <p className={s.text} style={{ marginTop: '1rem' }} data-row="streamer-next">
            {ts('nextStep')}
          </p>
          <NextLink href={channel.href} className={cn('t2f-focus', a.btn, a.coral)} style={{ marginTop: '1rem', textWrap: 'balance' }} onClick={() => onDone?.()} data-action="to-channel">
            {channel.label}
          </NextLink>
          {/* Дві дії (власник 2026-12-23): канал і пас у подарунок; «на головну» - у шапці. */}
          <GiftMore />
        </>
      ) : (
        <>
          <GiftsButton variant={variant} mt={18} />
          <DoneButton variant={variant} onDone={onDone} ghost={PASS_AFTER && variant === 'page'} mt={PASS_AFTER && variant === 'page' ? 8 : 18} />
        </>
      )}
      {variant === 'stream' && !streamer ? <MoreButton onDone={onDone} /> : null}
      {devicePass ? (
        <DeviceSignIn email={devicePass.email} onCodeSent={onCodeSent} />
      ) : (
        <p className={cn(s.note, s.noteSm)} style={{ marginTop: '0.875rem' }}>
          <Icon name="user" size={18} />
          <span>{t.rich('signedAs', { email, b: Bold })}</span>
        </p>
      )}
      <LinkRow items={[{ label: t('terms'), to: 'refunds' }]} mt={2} />
    </div>
  );
}

function Active({ variant, onDone, onCodeSent }: { variant: PassBuyVariant; onDone?: () => void; onCodeSent: () => void }) {
  const t = useTranslations('pass.buy');
  const p = useTranslations('pass.page');
  const ts = useTranslations('streamer.buy');
  const { streamer } = useMyStreamer();
  const channel = useChannelLink();
  const session = useSession().session;
  const user = session?.user ?? null;
  // Пас живе лише на цьому пристрої (гість): до першого акаунта, в який ввійдуть тут (рішення 2026-11-15).
  const devicePass = session?.passOn === 'device' ? session.devicePass : null;
  const since = session?.passSince ?? undefined;
  const links = usePassBuyLinks();
  // П-ДЗ 1: свято паса з `passNight` сервера замість «до кінця сезону».
  const night = usePassNight();
  const date = since !== undefined ? new Intl.DateTimeFormat(inSiteLocale({ uk: 'uk-UA', en: 'en-GB', es: 'es-ES', fr: 'fr-FR' }), { day: 'numeric', month: 'long' }).format(since) : null;
  return (
    <div className={col(variant)} data-phase="active">
      <div className={s.activeHead}>
        {/* Без іконки квитка: вона вже в заголовку вікна й у герої сторінки (v102). */}
        <span className={s.eyebrow}>{night ? t('activeEyebrowNight', { night }) : t('activeEyebrow')}</span>
        <span className={s.activeBadge}>
          <Icon name="tick" size={14} />
          {p('active')}
        </span>
      </div>
      <h3 className={s.failTitle} style={{ marginTop: '0.875rem' }}>
        {streamer ? ts('activeTitle') : t('activeTitle')}
      </h3>
      <p className={s.text}>
        {streamer && user
          ? ts.rich('activeText', { email: user.email, b: Bold })
          : devicePass && date
          ? t.rich(night ? 'activeTextGuestDeviceNight' : 'activeTextGuestDevice', { date, email: devicePass.email, b: Bold })
          : user && date
            ? t.rich(night ? 'activeTextNight' : 'activeText', { date, email: user.email, b: Bold })
            : night
              ? t('activeTextDeviceNight', { night })
              : t('activeTextDevice')}
      </p>
      {streamer ? (
        <NextLink href={channel.href} className={cn('t2f-focus', a.btn, a.coral)} style={{ marginTop: '1.25rem', textWrap: 'balance' }} onClick={() => onDone?.()} data-action="to-channel">
          {channel.label}
        </NextLink>
      ) : null}
      <GiftsButton variant={variant} mt={streamer ? 8 : 20} />
      <DoneButton variant={variant} onDone={onDone} ghost={!!streamer || (PASS_AFTER && variant === 'page')} mt={streamer || (PASS_AFTER && variant === 'page') ? 8 : 20} homeLabel={t('toHome')} />
      {streamer ? null : <StreamerMore />}
      <GiftMore />
      {variant === 'page' ? (
        links.passport !== null ? (
          <NextLink href={links.passport} className={cn('t2f-focus', a.btn, a.ghost)} style={{ marginTop: '0.5rem' }}>
            {t('passport')}
          </NextLink>
        ) : null
      ) : (
        <MoreButton onDone={onDone} />
      )}
      {devicePass ? <DeviceSignIn email={devicePass.email} onCodeSent={onCodeSent} /> : null}
      <LinkRow items={[{ label: t('refunds'), to: 'refunds' }, { label: t('help'), to: 'help' }]} mt={4} />
    </div>
  );
}

/** З Новорічним пасом: «Оформити пас для стрімера» - та сама картка в режимі стрімера (SPEC-27); не в продажу - нічого. */
function StreamerMore() {
  const ts = useTranslations('streamer.buy');
  const { ready } = useMyStreamer();
  const { product } = useStreamerProduct();
  if (!ready || !product || !PASS_PROMOTED) return null;
  return (
    <button
      type="button"
      className={cn('t2f-focus', a.btn, a.ghost)}
      style={{ marginTop: '0.5rem' }}
      onClick={() => usePassStore.getState().setMode('streamer')}
      data-action="streamer-more"
      title={ts('moreNote')}
    >
      <Icon name="broadcast" size={18} />
      {ts('more')}
    </button>
  );
}

/** З пасом: «Купити пас у подарунок» — та сама картка в режимі подарунка (SPEC-26). */
function GiftMore() {
  const tg = useTranslations('gift.form');
  if (!PASS_PROMOTED) return null;
  return (
    <button
      type="button"
      className={cn('t2f-focus', a.btn, a.ghost)}
      style={{ marginTop: '0.5rem' }}
      onClick={() => {
        const flow = usePassStore.getState();
        // Щойно оплачений пас показує успіх, поки етап не скинуто - без цього форма подарунка не відкрилась би.
        if (flow.phase === 'success') flow.reset();
        flow.setMode('gift');
      }}
      data-action="gift-more"
      title={tg('giftMoreNote')}
    >
      <Icon name="party" size={18} />
      {tg('giftMore')}
    </button>
  );
}

/** Плашка «Оплату повернено, пас вимкнено» (№9) над формою оплати на сторінці; без повернення — нічого. */
function WithRefund({ variant, children }: { variant: PassBuyVariant; children: ReactNode }) {
  return (
    <>
      {variant === 'page' ? <PassRefundedPlaque /> : null}
      {children}
    </>
  );
}

/** Продаж закрито (`lib/pass/sale.ts`): ціна й неактивна кнопка замість входу, згод і оплати. */
/** Після свята - чесно, що пас дає тепер (власник 2027-01-01). */
function AfterNote() {
  const t = useTranslations('offers.journey');
  if (!PASS_AFTER) return null;
  return (
    <p className={s.text} style={{ marginTop: '0.75rem' }} data-row="after-note">
      {t('note')}
    </p>
  );
}

function SaleClosed({ variant }: { variant: PassBuyVariant }) {
  const t = useTranslations('pass.buy');
  const price = formatUsd(useSitePrices().pass);
  return (
    <div className={col(variant)} data-phase="closed">
      <p className={s.text}>
        {inSiteLocale({
          uk: 'Продаж пасів на Новий рік 2026/27 завершено. Куплені паси працюють далі.',
          en: 'Pass sales for New Year 2026/27 are closed. Passes already bought keep working.',
          es: 'La venta de pases para el Año Nuevo 2026/27 ha terminado. Los pases comprados siguen funcionando.',
          fr: 'La vente des pass pour le Nouvel An 2026/27 est terminée. Les pass achetés restent valables.',
        })}
      </p>
      <button type="button" disabled className={cn(a.btn, a.disabled)} style={{ marginTop: '1rem' }} data-action="pay-closed">
        {t('pay', { price })}
      </button>
    </div>
  );
}

/** Скільки карток оформлення зараз на екрані (сторінка, вікно, блок головної). */
let shownCards = 0;

/** Картку закрили чи пішли зі сторінки: наступне відкриття — знову «Собі», а не вибраний раніше подарунок (власник 2026-12-27). */
function useSelfNextTime() {
  useEffect(() => {
    shownCards += 1;
    return () => {
      shownCards -= 1;
      // Не одразу: картку могли лише перемонтувати.
      setTimeout(() => {
        if (shownCards === 0) usePassStore.getState().startSelf();
      }, 0);
    };
  }, []);
}

/** Тіло картки оформлення за поточним станом. */
export function PassBuy(props: PassBuyProps) {
  const now = useNow({ granularity: 'minute' });
  useSelfNextTime();
  const view = usePassView();
  const signedIn = (useSession().session?.user ?? null) !== null;
  // «Увійти кодом» біля пасу пристрою: код уже надіслано — крок «Введи код» у цій же картці (без вікна й переходів).
  const [deviceCode, setDeviceCode] = useState(false);
  const { variant, onDone } = props;
  const column = usePassColumn();
  const giftId = usePassStore((st) => st.giftId);
  const onCodeSent = () => setDeviceCode(true);
  if (deviceCode && !signedIn && (view === 'success' || view === 'active')) {
    return <SignInCard variant={variant} initialStep={{ kind: 'code' }} />;
  }
  // Лишаються тільки результати вже зробленого: оплата в дорозі, куплений пас, подарунок з листа.
  const open = saleOpenAt(now);
  if (!open && !(view === 'giftReady' || view === 'success' || view === 'active' || view === 'pending')) {
    return <WithRefund variant={variant}><SaleClosed variant={variant} /></WithRefund>;
  }
  switch (view) {
    // Подарунок оплачено: десктоп і вікно — посилання й PDF у картці; телефон — плашка над пасом (`GiftNotices`), картка — оформлення.
    case 'giftReady':
      // Без входу (покупець відкрив посилання з листа) — спершу підтвердити пошту; далі подарунок відкриється тут.
      if (!signedIn) return <SignInCard variant={variant} />;
      if ((variant === 'stream' || column) && giftId) {
        return (
          <div className={col(variant)}>
            <GiftReady
              giftId={giftId}
              onMore={() => {
                usePassStore.getState().reset();
                usePassStore.getState().setMode('gift');
              }}
            />
          </div>
        );
      }
      if (!open) return <SaleClosed variant={variant} />;
      return signedIn ? <SignedForm variant={variant} /> : <SignInCard variant={variant} />;
    case 'success':
      return <Success variant={variant} onDone={onDone} onCodeSent={onCodeSent} />;
    case 'active':
      return <Active variant={variant} onDone={onDone} onCodeSent={onCodeSent} />;
    case 'startFailed':
      return <StartFailed />;
    case 'expired':
      return <Expired />;
    case 'pending':
      return <Pending variant={variant} onDone={onDone} />;
    case 'failed':
      return <Failed />;
    // Стан №9: оплату повернено, пас вимкнено — плашка над формою; купити знову можна (SPEC-17 AC-52).
    case 'signed':
      return <WithRefund variant={variant}><SignedForm variant={variant} /></WithRefund>;
    case 'opening':
      return <WithRefund variant={variant}>{signedIn ? <SignedForm variant={variant} /> : <SignInCard variant={variant} />}</WithRefund>;
    default:
      return <WithRefund variant={variant}><SignInCard variant={variant} /></WithRefund>;
  }
}
