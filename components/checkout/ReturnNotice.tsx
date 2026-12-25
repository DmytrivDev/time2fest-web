'use client';

/**
 * Повернення на сайт із чужої сторінки (стани для справжнього сервера, рішення власника 2026-11-13 «малюємо»):
 *   • `?order=<id>` — повернення з Creem: опитуємо статус замовлення (1 → 2 → 5 с, до 2 хв) і слухаємо канал;
 *     смуга «Перевіряємо оплату…» → «Оплату підтверджено» / «не пройшла» / «час минув» / «ще обробляється» /
 *     «не вдалося перевірити» (з «Перевірити ще»). Вікно пасу чи тосту, з якого пішли платити, саме бачить своє
 *     замовлення (`stores/pass`, `stores/toast` → `PaymentWatcher`), тож смуга — лише пояснення, що сталося.
 *   • `?signin=google` (і `&error=…`) — повернення з Google: «Завершуємо вхід…» → «Ти увійшов» / «не завершено».
 *     Новий акаунт (`&new=1`, Better Auth `newUserCallbackURL`) — одразу крок «Як тебе показувати» (нік і прапор,
 *     рішення власника 2026-11-14): вікном входу на місці чату, а на сторінці без вікон (`/pass/`) — сторінкою `/signup/`.
 *     Той, хто вже мав акаунт, кроку не бачить.
 * Обидві — спокійна смуга в потоці сторінки (як «Немає з’єднання»), не поверх відео. Параметр прибираємо з адреси одразу.
 * У `sim`: `/pass/?order=demo-paid` (`demo-pending`, `demo-declined`, `demo-expired`, `demo-cancelled`, `demo-refunded`),
 * затримка — `&simDelay=checkout.status:60000`, мережа — `&simFail=checkout.status:network`; Google — `/?signin=google`,
 * `/?signin=google&error=cancelled`, «завершуємо» — `&simDelay=auth.session:5000`; повний перехід Google з новим акаунтом —
 * перемикач «Google: повним переходом сторінки» (`window.__t2f.setGoogleRedirect(true)`) і «Увійти з Google».
 */
import { useTranslations } from 'next-intl';
import NextLink from 'next/link';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useOpenAuthWindow } from '@/components/auth/AuthWindow';
import { IconButton } from '@/components/primitives/IconButton';
import { StatusMessage, type StatusKind } from '@/components/primitives/StatusMessage';
import { authActions } from '@/lib/api/hooks/auth';
import { useOrderReturn, type OrderReturnState } from '@/lib/api/hooks/checkout';
import { useSitePath } from '@/lib/auth/paths';
import { useStreamerSection } from '@/components/streamers/useStreamerSection';
import { rememberReturn, rememberWelcome } from '@/lib/auth/returnTo';
import { usePassBuyLinks } from '@/lib/pass/buyLinks';
import { RETURN_PARAMS, takeReturnOrder } from '@/lib/checkout/returnUrl';
import { trackPassPurchase } from '@/lib/analytics/track';
import { funnelPaid } from '@/lib/analytics/funnel';
import { streamerActivated } from '@/lib/api/hooks/streamers';
import { isStreamerProduct } from '@/lib/streamers/product';
import { usePassStore } from '@/stores/pass';

/** Прочитати й прибрати параметр з адреси (раз після монтування — статичний експорт не знає параметрів). */
function takeParams(names: readonly string[]): Record<string, string> | null {
  const url = new URL(window.location.href);
  const out: Record<string, string> = {};
  for (const n of names) {
    const v = url.searchParams.get(n);
    if (v !== null) out[n] = v;
    url.searchParams.delete(n);
  }
  if (!Object.keys(out).length) return null;
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  return out;
}

/** Рамка смуги: типово — на всю ширину сторінки під шапкою; `frame` — клас рамки сторінки, що ставить смугу у свій контейнер. */
const FrameContext = createContext<string | undefined>(undefined);

function Strip({
  kind,
  children,
  action,
  onClose,
  data,
}: {
  kind: StatusKind;
  children: React.ReactNode;
  action?: React.ReactNode;
  onClose?: () => void;
  data: string;
}) {
  const t = useTranslations('common');
  const frame = useContext(FrameContext);
  return (
    <div
      className={frame === undefined ? 'px-4 pt-3' : frame || undefined}
      data-return-notice={data}
    >
      <StatusMessage
        kind={kind}
        className={frame === undefined ? 'mx-auto max-w-content-max' : undefined}
        action={
          onClose ? (
            <IconButton aria-label={t('close')} icon="close" onClick={onClose} />
          ) : undefined
        }
      >
        {/* Дія («Перевірити ще», «Увійти») — у рядку тексту: на телефоні смуга не стискає текст у вузьку колонку. */}
        {children}
        {action ? <> {action}</> : null}
      </StatusMessage>
    </div>
  );
}

const KIND: Record<OrderReturnState['kind'], StatusKind> = {
  checking: 'info',
  pending: 'info',
  paid: 'success',
  declined: 'error',
  cancelled: 'info',
  expired: 'error',
  slow: 'info',
  failed: 'offline',
  missing: 'error',
};

const SETUP_DISMISS_KEY = 't2f:acct-setup-dismissed:';

function setupDismissed(orderId: string): boolean {
  try {
    return window.localStorage.getItem(SETUP_DISMISS_KEY + orderId) === '1';
  } catch {
    return false;
  }
}

/** Друга смуга після оплати (SPEC-19, AC-29): акаунт без ніка → «Налаштуй акаунт»; дія відкриває крок профілю. Нік є — сервер не шле `accountNotice`. */
function AccountSetupNotice({
  orderId,
  streamer,
  profileStep,
}: {
  orderId: string;
  /** Оплачено пас для стрімера: нік - це назва каналу, тож налаштування в «Профілі», а не на сторінці реєстрації. */
  streamer: boolean;
  profileStep: ProfileStepPlace;
}) {
  const t = useTranslations('pay.return');
  const openAuth = useOpenAuthWindow();
  const router = useRouter();
  const sitePath = useSitePath();
  const section = useStreamerSection();
  const [hidden, setHidden] = useState(() => setupDismissed(orderId));
  if (hidden) return null;
  const close = () => {
    try {
      window.localStorage.setItem(SETUP_DISMISS_KEY + orderId, '1');
    } catch {
      /* без сховища смуга просто зникає до перезавантаження */
    }
    setHidden(true);
  };
  const open = () => {
    if (streamer) router.push(section);
    else if (profileStep === 'window') {
      void authActions.session().then((res) => {
        const email = res.ok ? (res.value.user?.email ?? '') : '';
        openAuth('signup', { step: { kind: 'welcome', email }, email });
      });
    } else {
      rememberReturn(window.location.pathname + window.location.search);
      rememberWelcome();
      router.push(sitePath('signup'));
    }
  };
  return (
    <Strip
      kind="info"
      data="account-setup"
      onClose={close}
      action={
        <button type="button" onClick={open} className="t2f-focus text-body-strong underline">
          {t('accountSetupAction')}
        </button>
      }
    >
      {t('accountSetup')}
    </Strip>
  );
}

function OrderNotice({
  orderId,
  onClose,
  profileStep,
}: {
  orderId: string;
  onClose: () => void;
  profileStep: ProfileStepPlace;
}) {
  const t = useTranslations('pay.return');
  const { state, retry } = useOrderReturn(orderId);
  const key = state.kind === 'paid' ? (state.order?.gift ? 'paidGift' : 'paidPass') : state.kind;
  const help = usePassBuyLinks().help;
  const final = state.kind !== 'checking' && state.kind !== 'pending';
  // Подія GA4 `purchase` — лише коли сервер підтвердив оплату паса (раз на замовлення, `trackPassPurchase`).
  const paidPass = state.kind === 'paid' && state.order?.product?.kind === 'pass' ? state.order : null;
  useEffect(() => {
    if (paidPass) {
      trackPassPurchase(paidPass.id, paidPass.price);
      funnelPaid(paidPass.id);
    }
  }, [paidPass]);
  // Подарунок оплачено (SPEC-26): картка одразу показує «Подарунок готовий» — замовлення вже не серед незавершених,
  // тож вікно паса саме про нього не дізнається (правка власника 2026-12-19).
  const paidGiftId = paidPass?.gift?.id;
  useEffect(() => {
    if (paidGiftId) usePassStore.setState({ phase: 'giftReady', giftId: paidGiftId, mode: 'gift', pendingSince: undefined, clientId: undefined, checkoutUrl: undefined });
  }, [paidGiftId]);
  // Пас стрімера оплачено (SPEC-27): картка показує успіх з кроком «Налаштувати інформацію про мій канал» - так само, як для подарунка.
  const paidStreamer = !!paidPass && isStreamerProduct(paidPass.product);
  useEffect(() => {
    if (!paidStreamer) return;
    void streamerActivated();
    usePassStore.setState({ phase: 'success', mode: 'streamer', pendingSince: undefined, clientId: undefined, checkoutUrl: undefined });
  }, [paidStreamer]);
  return (
    <>
      <Strip
        kind={KIND[state.kind]}
        data={`order-${state.kind}`}
        onClose={final ? onClose : undefined}
        action={
          state.kind === 'failed' ? (
            <button type="button" onClick={retry} className="t2f-focus text-body-strong underline">
              {t('retry')}
            </button>
          ) : state.kind === 'missing' && help !== null ? (
            <NextLink href={help} className="t2f-focus text-body-strong underline">
              {t('help')}
            </NextLink>
          ) : undefined
        }
      >
        {t(key)}
      </Strip>
      {state.kind === 'paid' && state.order?.accountNotice === 'setup' ? (
        <AccountSetupNotice orderId={orderId} streamer={paidStreamer} profileStep={profileStep} />
      ) : null}
    </>
  );
}

type GoogleState = 'checking' | 'ok' | 'failed';

/**
 * Де відкрити крок «Як тебе показувати» для нового акаунта: вікном (макет `(live)`) чи сторінкою (`/pass/` — без вікон);
 * `none` — не відкривати (передстарт, 6.1: вхід почався з кнопки паса — одразу оформлення; нік і прапор — сповіщенням у
 * дзвіночку після оплати).
 */
export type ProfileStepPlace = 'window' | 'page' | 'none';

function GoogleNotice({
  error,
  isNew,
  profileStep,
  onClose,
}: {
  error: string | undefined;
  isNew: boolean;
  profileStep: ProfileStepPlace;
  onClose: () => void;
}) {
  const t = useTranslations('auth.google');
  const [state, setState] = useState<GoogleState>(error ? 'failed' : 'checking');
  const [email, setEmail] = useState('');
  const openAuth = useOpenAuthWindow();
  const router = useRouter();
  const sitePath = useSitePath();
  const opened = useRef(false);
  useEffect(() => {
    if (error) return;
    let alive = true;
    // Свіжа сесія від сервісу (а не кеш): після переходу cookie вже поставив сервер.
    void authActions.session().then((res) => {
      if (!alive) return;
      const user = res.ok ? res.value.user : null;
      setEmail(user?.email ?? '');
      setState(user ? 'ok' : 'failed');
      // Новий акаунт: одразу «Як тебе показувати» (раз).
      if (!user || !isNew || opened.current || profileStep === 'none') return;
      opened.current = true;
      if (profileStep === 'window')
        openAuth('signup', { step: { kind: 'welcome', email: user.email }, email: user.email });
      else {
        rememberReturn(window.location.pathname + window.location.search);
        rememberWelcome();
        router.push(sitePath('signup'));
      }
    });
    return () => {
      alive = false;
    };
  }, [error, isNew, profileStep, openAuth, router, sitePath]);
  if (state === 'checking')
    return (
      <Strip kind="info" data="google-checking">
        {t('returning')}
      </Strip>
    );
  if (state === 'ok')
    return (
      <Strip kind="success" data="google-ok" onClose={onClose}>
        {t('returned', { email })}
      </Strip>
    );
  return (
    <Strip
      kind="error"
      data="google-failed"
      onClose={onClose}
      action={
        <NextLink
          href={sitePath('login')}
          onClick={() => rememberReturn(window.location.pathname + window.location.search)}
          className="t2f-focus text-body-strong underline"
        >
          {t('returnRetry')}
        </NextLink>
      }
    >
      {t('returnFailed')}
    </Strip>
  );
}

/** Відписка від листів-нагадувань за посиланням з листа (`/account/?unsubscribed=reminders`). */
function UnsubscribedNotice({ onClose }: { onClose: () => void }) {
  const t = useTranslations('account.unsubscribed');
  return (
    <Strip kind="success" data="unsubscribed-reminders" onClose={onClose}>
      {t('reminders')}
    </Strip>
  );
}

/** Смуги повернення з Creem і Google; ставиться раз на макет (як `OfflineNotice`). */
export function ReturnNotice({
  profileStep = 'window',
  frame,
}: {
  profileStep?: ProfileStepPlace;
  frame?: string;
}) {
  const [ret, setRet] = useState<{
    order?: string;
    google?: { error?: string; isNew: boolean };
    unsubscribed?: boolean;
  } | null>(null);
  useEffect(() => {
    // `error` без `signin` — не наше: так повертається прив’язка Google з кабінету (`?error=google-taken`, П-ДЗ 3), її
    // читає блок «Як ти входиш» (`AccountLogin`).
    const signin = new URL(window.location.href).searchParams.has('signin');
    // Номер замовлення зазвичай уже забрав з адреси скрипт у <head> (`lib/checkout/returnUrl`); у демо його немає - тоді з адреси.
    const early = takeReturnOrder();
    const url = takeParams([...RETURN_PARAMS, 'unsubscribed', ...(signin ? ['signin', 'error', 'new'] : [])]);
    if (!early && !url) return;
    const p: Record<string, string> = { ...(early ? { order: early } : {}), ...url };
    // eslint-disable-next-line react-hooks/set-state-in-effect -- одноразово після монтування: параметри адреси (статичний експорт)
    setRet({
      ...(p.order ? { order: p.order } : {}),
      // Посилання відписки з листа-нагадування (SPEC-19B AC-62): сервер уже вимкнув листи, сайт лише каже про це.
      ...(p.unsubscribed === 'reminders' ? { unsubscribed: true } : {}),
      ...(p.signin === 'google' ? { google: { error: p.error, isNew: p.new === '1' } } : {}),
    });
  }, []);
  if (!ret) return null;
  return (
    <FrameContext.Provider value={frame === undefined ? undefined : ''}>
      {/* Рамка сторінки — один контейнер на всі смуги (дві смуги в одній клітинці сітки лягали б одна на одну). */}
      <div className={frame === undefined ? 'contents' : `${frame} flex flex-col gap-2`}>
        {ret.google ? (
          <GoogleNotice
            error={ret.google.error}
            isNew={ret.google.isNew}
            profileStep={profileStep}
            onClose={() => setRet((r) => (r ? { ...r, google: undefined } : r))}
          />
        ) : null}
        {ret.unsubscribed ? (
          <UnsubscribedNotice onClose={() => setRet((r) => (r ? { ...r, unsubscribed: undefined } : r))} />
        ) : null}
        {ret.order ? (
          <OrderNotice
            orderId={ret.order}
            profileStep={profileStep}
            onClose={() => setRet((r) => (r ? { ...r, order: undefined } : r))}
          />
        ) : null}
      </div>
    </FrameContext.Provider>
  );
}
