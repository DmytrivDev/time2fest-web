'use client';

/**
 * Форма звернення на «Допомозі» (пакет 4.21; пакет 5.21 — рішення власника 2026-12-05): пошта (людина увійшла — пошта
 * облікового запису текстом із кнопкою «Змінити пошту», що робить поле редагованим лише для цього звернення; гість вводить
 * сам), тема зі списку (6; іде в заголовок листа), текст. Лист іде на support@time2fest.com з `Reply-To` — поштою людини
 * (`POST /api/support/contact`). Turnstile не використовуємо: захист від спаму — приховане поле-пастка (`website`, люди
 * його не бачать і не заповнюють), мінімальний час заповнення (`elapsedMs`; швидша відправка чекає решту часу, тож людину
 * це не зупиняє), ліміт частоти на сервері й перевірка довжини. Стани — «надіслано» і помилка. Лише наявні частини сайту:
 * `TextField`, `Textarea`, чипи-фільтри, `Button`, `StatusMessage`.
 */
import NextLink from 'next/link';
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
/** Мінімальний час від появи форми до відправки (той самий поріг на сервері — `SUPPORT_MIN_FILL_MS`). */
export const HELP_MIN_FILL_MS = 3000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Phase = 'idle' | 'sending' | 'sent';
type ErrKey = 'errEmail' | 'errMessage' | 'errRate' | 'errFailed';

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
  // Поле-пастка: людина його не бачить; заповнив — значить, робот (сервер тихо не надсилає лист).
  const [trap, setTrap] = useState('');
  // Час появи форми — для мінімального часу заповнення.
  const shownAt = useRef(0);
  useEffect(() => {
    shownAt.current = Date.now();
  }, []);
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
    setPhase('sending');
    setErr(null);
    try {
      // Відправка швидша за мінімальний час — людина просто трохи довше бачить «Надсилаємо…».
      const elapsed = Date.now() - shownAt.current;
      if (elapsed < HELP_MIN_FILL_MS) await new Promise((r) => setTimeout(r, HELP_MIN_FILL_MS - elapsed));
      const res = await fetch(HELP_CONTACT_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: mail, topic, message: text, locale, website: trap, elapsedMs: Date.now() - shownAt.current }),
      });
      if (res.ok) {
        setPhase('sent');
        return;
      }
      const body = (await res.json().catch(() => null)) as { code?: string } | null;
      setErr(res.status === 429 || body?.code === 'rate_limited' ? 'errRate' : 'errFailed');
    } catch {
      setErr('errFailed');
    }
    setPhase('idle');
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
            shownAt.current = Date.now();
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
        maxRows={10}
        className={s.message}
        counter
        counterFrom={MESSAGE_MAX - 500}
        error={fieldErr.message ? t('errMessage') : undefined}
      />
      {/* Поле-пастка для роботів: поза екраном, без фокуса з клавіатури, приховане від зчитувачів. */}
      <div className={s.trap} aria-hidden="true">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
        </label>
      </div>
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
              <NextLink href={privacyHref} className={cn('t2f-focus', s.link)}>
                {c}
              </NextLink>
            ),
          })}
        </p>
      </div>
    </form>
  );
}
