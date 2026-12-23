'use client';

/**
 * Сторінка друга `/gift/#<токен>` (SPEC-26 [Г15]): «{ім’я}, привіт!», «Цей пас - тобі в подарунок», підпис дарувальника;
 * без входу — Google або пошта з кодом (ті самі кроки, що в картці паса); увійшов — «Отримати пас» (`giftClaim`).
 * Стани: подарунок уже активовано (посилання одноразове), у тебе вже є пас (посилання живе - переслати іншому),
 * скасовано (гроші повернено), час минув, не знайдено, помилка мережі, забагато спроб.
 * Токен — лише у фрагменті адреси (не йде на сервер у запиті сторінки); читаємо раз і тримаємо в сесії вкладки (`lib/gift/storage`).
 */
import { useTranslations } from 'next-intl';
import NextLink from 'next/link';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  AgeLine,
  Bold,
  BusyButton,
  EmailField,
  ErrorLine,
  GoogleButton,
  Separator,
  authStyles as a,
} from '@/components/auth/AuthParts';
import { AuthSteps } from '@/components/auth/AuthSteps';
import { useAuthFlow } from '@/components/auth/useAuthFlow';
import { useHydrated } from '@/components/auth/session';
import { cn } from '@/components/primitives/cn';
import { withBasePath } from '@/lib/i18n/basePath';
import { Icon, type IconName } from '@/components/primitives/Icon';
import { getService } from '@/lib/api/services';
import type { GiftPublic } from '@/lib/api/contracts/checkout';
import { authActions, authSession, useSession } from '@/lib/api/hooks/auth';
import { usePassBuyLinks } from '@/lib/pass/buyLinks';
import { forgetGiftToken, takeGiftToken } from '@/lib/gift/storage';
import ps from '@/components/pass/pass.module.css';
import pc from '@/components/pass/passCard.module.css';
import { TicketArt } from '@/components/pass/PassPageParts';
import { GiftPerksLink } from './GiftPerks';
import g from './gift.module.css';

type ClaimState =
  | { kind: 'loading' }
  | { kind: 'ready'; gift: GiftPublic }
  | { kind: 'done' }
  | { kind: 'used' | 'owned' | 'revoked' | 'expired' | 'missing' | 'error' | 'limited' };

const noop = () => undefined;

/** Вхід у самій картці: Google (повернення на цю ж сторінку) або пошта → код із 6 цифр. */
/** `googleFirst` - головна (коралова) кнопка Google, «Отримати код» - другорядна (запрошення стрімера, 2026-12-23). */
export function ClaimSignIn({ title, googleFirst = false }: { title: string; googleFirst?: boolean }) {
  const au = useTranslations('auth');
  const flow = useAuthFlow({ mode: 'signin', onSignedIn: noop });
  const [google, setGoogle] = useState(false);
  const [googleFailed, setGoogleFailed] = useState(false);
  const run = useRef<AbortController | null>(null);
  useEffect(() => () => run.current?.abort(), []);
  const startGoogle = () => {
    if (google) return;
    setGoogle(true);
    setGoogleFailed(false);
    run.current?.abort();
    const ctl = new AbortController();
    run.current = ctl;
    void authActions
      .google({ returnPath: window.location.pathname, signal: ctl.signal })
      .then((res) => {
        if (ctl.signal.aborted) return;
        setGoogle(false);
        if (!res.ok) return setGoogleFailed(true);
        if (res.value.kind === 'redirect') window.location.assign(res.value.url);
      });
  };
  if (flow.step.kind === 'welcome') return null;
  return (
    <div className={cn(g.claimSignIn, pc.steps, pc.claimSteps)} data-row="gift-sign-in" data-step={flow.step.kind}>
      <h2 className={g.claimSignInTitle}>{title}</h2>
      {flow.step.kind !== 'form' ? (
        <AuthSteps flow={flow} variant="stream" onExit={() => flow.setStep({ kind: 'form' })} />
      ) : (
        <form
          noValidate
          className="flex flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            if (!flow.sending) flow.submitEmail();
          }}
        >
          <GoogleButton
            label={google ? au('google.title') : au('signin.google')}
            onClick={startGoogle}
            primary={googleFirst}
            className={a.mt16}
          />
          {googleFailed ? <ErrorLine mt={8}>{au('google.failed')}</ErrorLine> : null}
          <Separator label={au('signin.orEmail')} margin="16px 0" />
          <EmailField
            value={flow.email}
            onChange={flow.setEmail}
            hint={au('email.hint')}
            error={flow.emailIssue ? au(`email.${flow.emailIssue}`) : null}
            readOnly={flow.sending}
          />
          <BusyButton
            busy={flow.sending}
            busyLabel={au('sending')}
            tone={googleFirst ? 'second' : 'coral'}
            className={googleFirst ? a.mt12 : a.mt16}
            action="send-code"
          >
            {au('email.submit')}
          </BusyButton>
          {flow.sendFailed ? <ErrorLine mt={12}>{au('code.sendFailedNetwork')}</ErrorLine> : null}
          <AgeLine mode="signin" mt={8} />
        </form>
      )}
    </div>
  );
}

/** Квиток паса — той самий малюнок, що в героя сторінки паса (`TicketArt`): кремовий квиток, нічне місто, салют, «СЕЗОН 2026/27». */
function Ticket() {
  const t = useTranslations('pass.buy');
  return (
    <div role="img" aria-label={`${t('ticketName')} 2026/27`} className={g.claimTicket}>
      <TicketArt brand={t('ticketBrand')} title={t('ticketName')} season={t('ticketSeason')} />
    </div>
  );
}

export function StateCard({
  icon,
  title,
  text,
  children,
  data,
}: {
  icon: IconName;
  title: string;
  text?: React.ReactNode;
  children?: React.ReactNode;
  data: string;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo({ top: 0 });
    ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className={g.claimCard} data-gift-state={data}>
      <span aria-hidden="true" className={g.claimBadge}>
        <Icon name={icon} size={24} />
      </span>
      <h1 ref={ref} tabIndex={-1} className={cn(g.claimStateTitle, 'focus:outline-none')} style={{ textWrap: 'balance' }}>
        {title}
      </h1>
      {text ? <p className={g.claimText} style={{ textWrap: 'pretty' }}>{text}</p> : null}
      {children}
    </div>
  );
}

function Links({ primary }: { primary?: 'home' | 'pass' }) {
  const t = useTranslations('gift.claim');
  const links = usePassBuyLinks();
  return (
    <>
      <NextLink
        href={links.home}
        className={cn('t2f-focus', a.btn, primary === 'home' ? a.coral : a.ghost)}
        style={{ marginTop: '1.25rem' }}
        data-action="home"
      >
        {t('toHome')}
      </NextLink>
      <NextLink
        href={links.pass}
        className={cn('t2f-focus', a.btn, a.ghost)}
        style={{ marginTop: '0.5rem' }}
        data-action="pass"
      >
        {t('toPass')}
      </NextLink>
    </>
  );
}

/** Що показати за токеном (`giftLookup`): невідомий і неоплачений — однаково «не знайдено». */
async function lookupState(token: string | null): Promise<ClaimState> {
  if (!token) return { kind: 'missing' };
  const res = await getService('checkout').giftLookup(token);
  if (res.ok) {
    const st = res.value.status;
    return st === 'ready'
      ? { kind: 'ready', gift: res.value }
      : { kind: st === 'activated' ? 'used' : st };
  }
  if (res.error.code === 'not_found') return { kind: 'missing' };
  return { kind: res.error.code === 'rate_limited' ? 'limited' : 'error' };
}

export function GiftClaim() {
  const t = useTranslations('gift.claim');
  const hydrated = useHydrated();
  const user = useSession().session?.user ?? null;
  const [state, setState] = useState<ClaimState>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const token = useRef<string | null>(null);

  const load = useCallback(() => {
    void lookupState(token.current).then(setState);
  }, []);

  useEffect(() => {
    const read = () => {
      token.current = takeGiftToken();
      load();
    };
    read();
    // Інше посилання в тій самій вкладці (`/gift/#…` → `/gift/#…`) не перезавантажує сторінку — читаємо новий фрагмент.
    const onHash = () => {
      if (window.location.hash.length > 1) read();
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [load]);

  const claim = async () => {
    const tk = token.current;
    if (!tk || busy) return;
    setBusy(true);
    const res = await getService('checkout').giftClaim(tk);
    setBusy(false);
    if (res.ok) {
      forgetGiftToken();
      void authSession.refresh();
      return setState({ kind: 'done' });
    }
    const reason = res.error.reason;
    if (reason === 'sign-in-required') return void authSession.refresh();
    if (reason === 'pass-owned') return setState({ kind: 'owned' });
    if (reason === 'gift-used') return setState({ kind: 'used' });
    if (reason === 'gift-revoked') return setState({ kind: 'revoked' });
    if (reason === 'gift-expired') return setState({ kind: 'expired' });
    if (res.error.code === 'not_found') return setState({ kind: 'missing' });
    setState({ kind: res.error.code === 'rate_limited' ? 'limited' : 'error' });
  };

  let body: React.ReactNode;
  if (!hydrated || state.kind === 'loading') {
    body = (
      <div className={g.claimCard} role="status" aria-live="polite" data-gift-state="loading">
        {/* Статичний HTML (до гідратації) теж має один <h1> (check:prelaunch); видимий заголовок з’являється зі станом. */}
        <h1 className="sr-only">{t('title')}</h1>
        <p className={g.claimText} style={{ marginTop: 0 }}>
          {t('loading')}
        </p>
      </div>
    );
  } else if (state.kind === 'ready') {
    const gift = state.gift;
    body = (
      <div
        className={cn(g.claimCard, g.claimFest)}
        style={
          {
            '--gift-bg': `url(${withBasePath('/gift/card-bg.webp')})`,
          } as CSSProperties
        }
        data-gift-state="ready"
      >
        <span className={g.claimEyebrow}>
          <Icon name="party" size={16} />
          {t('eyebrow')}
        </span>
        <p className={g.claimHello}>
          {gift.recipientName ? t('hello', { name: gift.recipientName }) : t('helloNoName')}
        </p>
        <h1 className={g.claimTitle}>{t('title')}</h1>
        {gift.signature ? (
          <p className={g.claimFrom}>{t.rich('from', { signature: gift.signature, b: Bold })}</p>
        ) : null}
        <Ticket />
        <GiftPerksLink />
        <p className={g.claimLead}>{t('lead')}</p>
        {user ? (
          <div className={g.claimSignIn}>
            <p className={a.hint} style={{ marginTop: 0 }}>
              {t.rich('activateAs', { email: user.email, b: Bold })}{' '}
              <button
                type="button"
                className={cn('t2f-focus', ps.notYou)}
                onClick={() => void authActions.signOut()}
              >
                {t('notYou')}
              </button>
            </p>
            <BusyButton
              type="button"
              busy={busy}
              busyLabel={t('activating')}
              tone="coral"
              className={a.mt12}
              onClick={() => void claim()}
              action="gift-claim"
            >
              {t('activate')}
            </BusyButton>
          </div>
        ) : (
          <ClaimSignIn title={t('signInTitle')} />
        )}
      </div>
    );
  } else if (state.kind === 'done') {
    body = (
      <StateCard
        icon="tick"
        title={t('doneTitle')}
        text={user ? t.rich('doneText', { email: user.email, b: Bold }) : null}
        data="done"
      >
        <Links primary="home" />
      </StateCard>
    );
  } else if (state.kind === 'used') {
    body = (
      <StateCard icon="check-circle" title={t('usedTitle')} text={t('usedText')} data="used">
        <Links />
      </StateCard>
    );
  } else if (state.kind === 'owned') {
    body = (
      <StateCard icon="ticket-check" title={t('ownedTitle')} text={t('ownedText')} data="owned">
        <Links />
      </StateCard>
    );
  } else if (state.kind === 'revoked' || state.kind === 'expired') {
    body = (
      <StateCard
        icon="clock-wide"
        title={t(`${state.kind}Title`)}
        text={t(`${state.kind}Text`)}
        data={state.kind}
      >
        <Links />
      </StateCard>
    );
  } else if (state.kind === 'missing') {
    body = (
      <StateCard icon="link-off" title={t('missingTitle')} text={t('missingText')} data="missing">
        <Links />
      </StateCard>
    );
  } else {
    body = (
      <StateCard
        icon="alert-bold"
        title={t('errorTitle')}
        text={state.kind === 'limited' ? t('limitedText') : t('errorText')}
        data={state.kind}
      >
        <button
          type="button"
          className={cn('t2f-focus', a.btn, a.coral)}
          style={{ marginTop: '1.25rem' }}
          onClick={() => {
            setState({ kind: 'loading' });
            load();
          }}
          data-action="retry"
        >
          {t('retry')}
        </button>
      </StateCard>
    );
  }
  return (
    <main
      id="content"
      tabIndex={-1}
      className={cn(g.claim, 'focus:outline-none')}
      data-page="S-GIFT"
    >
      {body}
    </main>
  );
}
