'use client';

/**
 * Форма звернення на «Допомозі» (пакет 4.21, рішення власника 2026-12-04): пошта (людина увійшла — пошта облікового
 * запису текстом із кнопкою «Змінити пошту», що робить поле редагованим лише для цього звернення; гість вводить сам),
 * тема зі списку (6; іде в заголовок листа), текст, перевірка Cloudflare Turnstile. Лист іде на
 * support@time2fest.com з `Reply-To` — поштою людини (`POST /api/support/contact`, сервер: ліміт частоти й перевірка
 * Turnstile). Стани — «надіслано» і помилка. Лише наявні частини сайту: `TextField`, `Textarea`, чипи-фільтри, `Button`,
 * `StatusMessage`. Ключ сайту Turnstile — `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (секрет — лише на сервері).
 */
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/primitives/Button';
import { Chip } from '@/components/primitives/Chip';
import { StatusMessage } from '@/components/primitives/StatusMessage';
import { TextField } from '@/components/primitives/TextField';
import { Textarea } from '@/components/primitives/Textarea';
import { cn } from '@/components/primitives/cn';
import { useSession } from '@/lib/api/hooks/auth';
import s from './helpForm.module.css';

export const HELP_TOPICS = ['pass', 'refund', 'account', 'streams', 'tech', 'other'] as const;
export type HelpTopic = (typeof HELP_TOPICS)[number];

export const HELP_CONTACT_URL = '/api/support/contact';
const MESSAGE_MIN = 10;
const MESSAGE_MAX = 5000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';
const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

interface TurnstileApi {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  reset(id?: string): void;
  remove(id?: string): void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<TurnstileApi | undefined> | null = null;
function loadTurnstile(): Promise<TurnstileApi | undefined> {
  if (typeof window === 'undefined') return Promise.resolve(undefined);
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptPromise ??= new Promise((resolve) => {
    const el = document.createElement('script');
    el.src = TURNSTILE_SRC;
    el.async = true;
    el.defer = true;
    el.onload = () => resolve(window.turnstile);
    el.onerror = () => {
      scriptPromise = null;
      resolve(undefined);
    };
    document.head.appendChild(el);
  });
  return scriptPromise;
}

/** Віджет Turnstile: токен — у `onToken`; прострочився чи помилка — `null`. */
function Turnstile({ onToken, resetKey, locale }: { onToken: (t: string | null) => void; resetKey: number; locale: string }) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const cb = useRef(onToken);
  useEffect(() => {
    cb.current = onToken;
  });
  useEffect(() => {
    if (!SITE_KEY) return;
    let cancelled = false;
    void loadTurnstile().then((api) => {
      if (cancelled || !api || !box.current) return;
      widget.current = api.render(box.current, {
        sitekey: SITE_KEY,
        theme: 'dark',
        language: locale,
        action: 'support-contact',
        callback: (t: string) => cb.current(t),
        'expired-callback': () => cb.current(null),
        'error-callback': () => cb.current(null),
      });
    });
    return () => {
      cancelled = true;
      if (widget.current) window.turnstile?.remove(widget.current);
      widget.current = null;
    };
  }, [locale]);
  useEffect(() => {
    if (resetKey && widget.current) {
      window.turnstile?.reset(widget.current);
      cb.current(null);
    }
  }, [resetKey]);
  return <div ref={box} className={s.captcha} data-help-captcha="" />;
}

type Phase = 'idle' | 'sending' | 'sent';
type ErrKey = 'errEmail' | 'errMessage' | 'errCaptcha' | 'errRate' | 'errFailed';

export function HelpContactForm({ supportEmail, privacyHref }: { supportEmail: string; privacyHref: string }) {
  const t = useTranslations('prelaunch.helpForm');
  const locale = useLocale();
  const sessionEmail = useSession().session?.user?.email ?? '';
  const [typed, setTyped] = useState<string | null>(null);
  // Увійшла людина — її пошта показується текстом, поки не натиснули «Змінити пошту».
  const email = typed ?? sessionEmail;
  const locked = typed === null && sessionEmail !== '';
  const [topic, setTopic] = useState<HelpTopic>('pass');
  const [message, setMessage] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [phase, setPhase] = useState<Phase>('idle');
  const [err, setErr] = useState<ErrKey | null>(null);
  const [fieldErr, setFieldErr] = useState<{ email?: boolean; message?: boolean }>({});

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (phase === 'sending') return;
    const mail = email.trim();
    const text = message.trim();
    const bad = { email: !EMAIL_RE.test(mail) || mail.length > 254, message: text.length < MESSAGE_MIN };
    setFieldErr(bad);
    if (bad.email || bad.message) {
      setErr(null);
      return;
    }
    if (!token) {
      setErr(SITE_KEY ? 'errCaptcha' : 'errFailed');
      return;
    }
    setPhase('sending');
    setErr(null);
    try {
      const res = await fetch(HELP_CONTACT_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: mail, topic, message: text, locale, turnstileToken: token }),
      });
      if (res.ok) {
        setPhase('sent');
        return;
      }
      const body = (await res.json().catch(() => null)) as { code?: string } | null;
      setErr(res.status === 429 || body?.code === 'rate_limited' ? 'errRate' : res.status === 403 ? 'errCaptcha' : 'errFailed');
    } catch {
      setErr('errFailed');
    }
    setPhase('idle');
    // Токен Turnstile одноразовий: після спроби — новий.
    setResetKey((k) => k + 1);
  };

  if (phase === 'sent') {
    return (
      <div className={s.form} data-help-form="sent" role="status">
        <StatusMessage kind="success">
          <b>{t('sentTitle')}</b> {t('sentText', { email: email.trim() })}
        </StatusMessage>
        <Button
          variant="secondary"
          className={s.again}
          onClick={() => {
            setMessage('');
            setToken(null);
            setPhase('idle');
          }}
        >
          {t('again')}
        </Button>
      </div>
    );
  }

  return (
    <form className={s.form} onSubmit={submit} noValidate data-help-form="" aria-label={t('formLabel')}>
      {locked ? (
        <div className={s.account} data-help-email="account">
          <div className={s.accountText}>
            <span className="text-label-sm text-text-secondary">{t('email')}</span>
            <span className={s.accountMail}>{sessionEmail}</span>
          </div>
          <Button variant="secondary" iconLeft="pencil" onClick={() => setTyped(sessionEmail)}>
            {t('changeEmail')}
          </Button>
        </div>
      ) : (
        <TextField
          label={t('email')}
          type="email"
          name="email"
          autoComplete="email"
          value={email}
          maxLength={254}
          onChange={(e) => {
            setTyped(e.target.value);
            if (fieldErr.email) setFieldErr((f) => ({ ...f, email: false }));
          }}
          placeholder="name@example.com"
          error={fieldErr.email ? t('errEmail') : undefined}
        />
      )}
      <fieldset className={s.topics}>
        <legend className="text-label-sm text-text-secondary">{t('topic')}</legend>
        <div className={s.chips}>
          {HELP_TOPICS.map((k) => (
            <Chip key={k} variant="filter" selected={topic === k} onSelectedChange={() => setTopic(k)}>
              {t(`topics.${k}`)}
            </Chip>
          ))}
        </div>
      </fieldset>
      <Textarea
        label={t('message')}
        name="message"
        value={message}
        onChange={(e) => {
          setMessage(e.target.value);
          if (fieldErr.message) setFieldErr((f) => ({ ...f, message: false }));
        }}
        placeholder={t('messagePlaceholder')}
        maxLength={MESSAGE_MAX}
        counter
        counterFrom={MESSAGE_MAX - 500}
        error={fieldErr.message ? t('errMessage') : undefined}
      />
      <Turnstile onToken={setToken} resetKey={resetKey} locale={locale} />
      {err ? (
        <StatusMessage kind="error" className={s.err}>
          {t(err, { email: supportEmail })}
        </StatusMessage>
      ) : null}
      <div className={s.foot}>
        <Button type="submit" variant="coral" loading={phase === 'sending'} iconLeft="send" className={s.send}>
          {phase === 'sending' ? t('sending') : t('send')}
        </Button>
        <p className={s.privacy}>
          {t.rich('privacy', {
            link: (c) => (
              <a href={privacyHref} className={cn('t2f-focus', s.link)}>
                {c}
              </a>
            ),
          })}
        </p>
      </div>
    </form>
  );
}
