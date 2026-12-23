'use client';

/**
 * Запрошення стрімера `/streamer/<код>` (SPEC-27): «Привіт, <нік>», сертифікат пасу для стрімера, подарунок від Time2Fest, що він
 * дає, вхід тут же (Google або пошта з кодом) - і пас активується сам. Хто прийшов уже з входом, натискає «Отримати пас»:
 * так видно, на який акаунт він ляже. Далі - поля каналу; нік зайнятий - спершу звичайний крок ніка.
 */
import { useTranslations } from 'next-intl';
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Bold, BusyButton, authStyles as a } from '@/components/auth/AuthParts';
import { useHydrated } from '@/components/auth/session';
import { ClaimSignIn, StateCard } from '@/components/gift/GiftClaim';
import g from '@/components/gift/gift.module.css';
import { TicketArt } from '@/components/pass/PassPageParts';
import ps from '@/components/pass/pass.module.css';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import type { StreamerInvitePublic } from '@/lib/api/contracts/streamers';
import { authActions, authSession, useProfile, useSession, profileResource } from '@/lib/api/hooks/auth';
import { streamerActions, streamerActivated } from '@/lib/api/hooks/streamers';
import type { ApiError } from '@/lib/api/result';
import { sitePath, useSitePath } from '@/lib/auth/paths';
import { currentPath, rememberReturn, rememberWelcome } from '@/lib/auth/returnTo';
import { withBasePath } from '@/lib/i18n/basePath';
import { inviteCodeFrom } from '@/lib/streamers/inviteCode';
import type { InviteMedia } from '@/lib/scene/inviteMedia';
import { InviteHero, InviteTiles } from './InviteAbout';
import s from './invite.module.css';
import { StreamerPerks } from './StreamerPerks';
import { useStreamerSection } from './useStreamerSection';
import { validateNick } from '@time2fest/rules/text';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; invite: StreamerInvitePublic }
  | { kind: 'done'; nick: string; nickApplied: boolean }
  | { kind: 'mine' }
  | { kind: 'used' }
  | { kind: 'owned' }
  | { kind: 'revoked' }
  | { kind: 'expired' }
  | { kind: 'missing' }
  | { kind: 'error' | 'limited'; during: 'lookup' | 'claim' };

const REASON: Readonly<Record<string, 'used' | 'revoked' | 'expired' | 'owned'>> = {
  'invite-used': 'used',
  'invite-revoked': 'revoked',
  'invite-expired': 'expired',
  'streamer-owned': 'owned',
};

function failed(e: ApiError, during: 'lookup' | 'claim'): State {
  const known = REASON[e.reason ?? ''];
  if (known) return { kind: known };
  if (e.code === 'not_found') return { kind: 'missing' };
  return { kind: e.code === 'rate_limited' ? 'limited' : 'error', during };
}

async function lookup(code: string | null): Promise<State> {
  if (!code) return { kind: 'missing' };
  const res = await streamerActions.inviteLookup(code);
  if (!res.ok) return failed(res.error, 'lookup');
  if (res.value.mine) return { kind: 'mine' };
  return res.value.status === 'ready' ? { kind: 'ready', invite: res.value } : { kind: res.value.status };
}

/** Повернулись із Google на цю ж адресу: людина щойно ввійшла саме заради паса. */
const backFromGoogle = () => typeof window !== 'undefined' && new URL(window.location.href).searchParams.get('signin') === 'google';

function LinkButton({ href, tone, action, onClick, children }: { href: string; tone: 'coral' | 'ghost'; action: string; onClick?: () => void; children: React.ReactNode }) {
  return (
    <NextLink href={href} onClick={onClick} className={cn('t2f-focus', a.btn, a[tone])} style={{ marginTop: tone === 'coral' ? '1.25rem' : '0.5rem' }} data-action={action}>
      {children}
    </NextLink>
  );
}

export function StreamerInvite({ media }: { media?: InviteMedia }) {
  const t = useTranslations('streamer.invite');
  const tb = useTranslations('streamer.buy');
  const p = useTranslations('pass.buy');
  const hydrated = useHydrated();
  const { ready: sessionReady, session } = useSession();
  const user = session?.user ?? null;
  const myNick = useProfile()?.nick ?? null;
  const router = useRouter();
  const path = useSitePath();
  const section = useStreamerSection();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const code = useRef<string | null>(null);
  /** Активувати щойно з’явиться сесія: вхід у цій картці чи повернення з Google. */
  const [auto, setAuto] = useState(backFromGoogle);

  const load = useCallback(() => {
    void lookup(code.current).then(setState);
  }, []);
  useEffect(() => {
    const read = () => {
      code.current = inviteCodeFrom(window.location);
      load();
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, [load]);

  const claiming = useRef(false);
  const claim = useCallback(async (nick: string) => {
    if (!code.current || claiming.current) return;
    claiming.current = true;
    setBusy(true);
    const res = await streamerActions.inviteClaim(code.current);
    claiming.current = false;
    setBusy(false);
    setAuto(false);
    if (res.ok) {
      streamerActivated();
      void authSession.refresh();
      void profileResource.refresh(); // нік і прапор щойно поставив сервер - шапка й чат мають їх показати
      return setState({ kind: 'done', nick, nickApplied: res.value.nickApplied });
    }
    // Сесія скінчилась, поки сторінка була відкрита: знову кроки входу.
    if (res.error.reason === 'sign-in-required' || res.error.code === 'unauthorized') return void authSession.refresh();
    setState(failed(res.error, 'claim'));
  }, []);

  const signedOut = hydrated && sessionReady && user === null;
  const readyNick = state.kind === 'ready' ? state.invite.nick : null;
  useEffect(() => {
    if (readyNick === null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- вхід почнеться з цієї картки: далі активуємо самі
    if (signedOut) setAuto(true);
    else if (user && auto) void claim(readyNick);
  }, [readyNick, signedOut, user, auto, claim]);

  const home = (tone: 'coral' | 'ghost') => (
    <LinkButton href={path('home')} tone={tone} action="home">
      {t('toHome')}
    </LinkButton>
  );
  const toChannel = (
    <LinkButton href={section} tone="coral" action="to-channel">
      {t('toChannel')}
    </LinkButton>
  );

  let body: React.ReactNode;
  if (!hydrated || state.kind === 'loading') {
    body = (
      <div className={cn(g.claimCard, s.wait)} role="status" aria-live="polite" data-invite-state="loading">
        <h1 className="sr-only">{t('title')}</h1>
        <p className={g.claimText} style={{ marginTop: 0 }}>
          {t('loading')}
        </p>
      </div>
    );
  } else if (state.kind === 'ready') {
    const { nick, channelName } = state.invite;
    body = (
      <div className={cn(g.claimCard, g.claimFest)} style={{ '--gift-bg': `url(${withBasePath('/gift/card-bg.webp')})` } as CSSProperties} data-invite-state="ready">
        <span className={g.claimEyebrow}>
          <Icon name="party" size={16} />
          {t('eyebrow')}
        </span>
        <p className={g.claimHello}>{nick ? t('hello', { nick }) : t('helloNoNick')}</p>
        <h1 className={g.claimTitle}>{t('title')}</h1>
        <p className={g.claimFrom}>
          {channelName && channelName !== nick ? t.rich('fromFor', { name: channelName, b: Bold }) : t.rich('from', { b: Bold })}
        </p>
        <div role="img" aria-label={`${tb('ticketName')} 2026/27`} className={g.claimTicket}>
          <TicketArt brand={p('ticketBrand')} title={tb('ticketName')} season={p('ticketSeason')} streamer />
        </div>
        <StreamerPerks />
        {user ? (
          <div className={g.claimSignIn} data-row="invite-account">
            <p className={a.hint} style={{ marginTop: 0 }}>
              {t.rich('activateAs', { email: user.email, b: Bold })}{' '}
              <button type="button" className={cn('t2f-focus', ps.notYou)} onClick={() => void authActions.signOut()}>
                {t('notYou')}
              </button>
            </p>
            <BusyButton type="button" busy={busy || auto} busyLabel={t('activating')} tone="coral" className={a.mt12} onClick={() => void claim(nick)} action="invite-claim">
              {t('activate')}
            </BusyButton>
          </div>
        ) : (
          <ClaimSignIn title={t('signInTitle')} googleFirst />
        )}
      </div>
    );
  } else if (state.kind === 'done') {
    // Нік із запрошення зайняв хтось інший, а свого ще немає - спершу звичайний крок ніка, потім канал.
    const needNick = !state.nickApplied && !myNick;
    const email = user?.email ?? '';
    body = (
      <StateCard icon="tick" title={t('doneTitle')} text={t.rich(needNick ? (validateNick(state.nick) === null ? 'nickText' : 'nickRefusedText') : 'doneText', { email, nick: state.nick, b: Bold })} data="done">
        {needNick ? (
          <button
            type="button"
            className={cn('t2f-focus', a.btn, a.coral)}
            style={{ marginTop: '1.25rem' }}
            onClick={() => {
              rememberReturn(withBasePath(section));
              rememberWelcome();
              router.push(sitePath('signup'));
            }}
            data-action="to-nick"
          >
            {t('toNick')}
          </button>
        ) : (
          toChannel
        )}
        {home('ghost')}
      </StateCard>
    );
  } else if (state.kind === 'mine' || state.kind === 'owned') {
    body = (
      <StateCard icon="ticket-check" title={t(`${state.kind}Title`)} text={t(`${state.kind}Text`)} data={state.kind}>
        {toChannel}
        {home('ghost')}
      </StateCard>
    );
  } else if (state.kind === 'used') {
    body = (
      <StateCard icon="check-circle" title={t('usedTitle')} text={t('usedText')} data="used">
        {user ? null : (
          <LinkButton href={path('login')} tone="coral" action="sign-in" onClick={() => rememberReturn(currentPath())}>
            {t('signIn')}
          </LinkButton>
        )}
        {home(user ? 'coral' : 'ghost')}
      </StateCard>
    );
  } else if (state.kind === 'revoked' || state.kind === 'expired' || state.kind === 'missing') {
    body = (
      <StateCard icon={state.kind === 'missing' ? 'link-off' : 'clock-wide'} title={t(`${state.kind}Title`)} text={t(`${state.kind}Text`)} data={state.kind}>
        {home('coral')}
      </StateCard>
    );
  } else {
    body = (
      <StateCard icon="alert-bold" title={state.during === 'claim' ? t('claimErrorTitle') : t('errorTitle')} text={state.kind === 'limited' ? t('limitedText') : t('errorText')} data={state.kind}>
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
  const invited = !hydrated || state.kind === 'loading' || state.kind === 'ready';
  return (
    <main id="content" tabIndex={-1} className={cn(s.page, 'focus:outline-none')} data-page="S-STREAMER" data-first={invited ? 'about' : 'card'}>
      <InviteHero media={media} />
      <div className={s.side}>{body}</div>
      <InviteTiles media={media} />
    </main>
  );
}
