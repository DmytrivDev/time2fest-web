/**
 * SPEC-25 W33m — renders the six user letters x uk/en/es/fr with synthetic data into `--out` (HTML + text + index) and
 * self-checks them (24 files, `lang` equals the locale, no Cyrillic outside uk). Writes only under `--out`; no real data.
 * Run: `cd server && npx tsx scripts/mail-samples.ts --out <dir>`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { changeEmailCodeMail } from '../src/mail/templates/changeEmailCode';
import { passPurchaseConsentMail } from '../src/mail/templates/passPurchaseConsent';
import { passRefundAutoMail } from '../src/mail/templates/passRefundAuto';
import { reminderMail } from '../src/mail/templates/reminder';
import { signInCodeMail } from '../src/mail/templates/signInCode';
import { streamerApprovedMail } from '../src/mail/templates/streamerApproved';
import { streamerInviteLink } from '@time2fest/contracts';
import type { MailMessage } from '../src/mail/ports';

const LOCALES = ['uk', 'en', 'es', 'fr'] as const;
const FROM = 'Time2Fest <hello@mail.time2fest.com>';
const TO = 'sample@example.com';
const SITE = 'https://time2fest.com';
const MIDNIGHT = Date.UTC(2026, 11, 31, 23, 0, 0);

const outIdx = process.argv.indexOf('--out');
const outArg = outIdx >= 0 ? process.argv[outIdx + 1] : undefined;
if (!outArg) {
  console.error('usage: mail-samples.ts --out <dir>');
  process.exit(2);
}
const out = resolve(outArg);
mkdirSync(out, { recursive: true });

type Maker = (locale: (typeof LOCALES)[number]) => MailMessage;
const LETTERS: Record<string, Maker> = {
  'sign-in-code': (locale) => signInCodeMail({ code: '123456', id: `sample-signin-${locale}`, from: FROM, to: TO, locale }),
  'change-email-code': (locale) => changeEmailCodeMail({ code: '123456', id: `sample-change-${locale}`, from: FROM, to: TO, locale }),
  'pass-consent': (locale) =>
    passPurchaseConsentMail({
      orderId: `sample-order-${locale}`, from: FROM, to: TO, locale, priceCents: 700, currency: 'USD', paidAt: MIDNIGHT - 86_400_000,
      textVersion: 'v1', consentAge18At: MIDNIGHT - 86_400_000, consentSupplyAt: MIDNIGHT - 86_400_000, siteUrl: SITE,
    }),
  'pass-refund-auto': (locale) =>
    passRefundAutoMail({ orderId: `sample-refund-${locale}`, from: FROM, to: TO, priceCents: 700, currency: 'USD', reason: 'pass-owned', locale }),
  'streamer-approved': (locale) =>
    streamerApprovedMail({
      app: { id: `sample-${locale}`, name: 'Alex', channelName: 'Nova Plays', email: TO, locale },
      link: streamerInviteLink(SITE, locale, 'ABCD2345'), siteUrl: SITE,
    }),
  reminder: (locale) =>
    reminderMail({
      id: `sample-reminder-${locale}`, from: FROM, to: TO, locale, siteUrl: SITE, midnightMs: MIDNIGHT,
      unsubscribeUrl: `${SITE}/api/unsubscribe/reminders?t=sample`,
      events: [
        { name: 'Japan', url: `${SITE}/country/japan/`, iso: 'JP', city: 'Tokyo' },
        { name: 'Australia', url: `${SITE}/country/australia/`, iso: 'AU' },
      ],
    }),
};

const errors: string[] = [];
const index: string[] = [];
let files = 0;
for (const [letter, make] of Object.entries(LETTERS)) {
  for (const locale of LOCALES) {
    const m = make(locale);
    writeFileSync(resolve(out, `${letter}.${locale}.html`), m.html, 'utf8');
    writeFileSync(resolve(out, `${letter}.${locale}.txt`), m.text, 'utf8');
    files += 1;
    index.push(`${letter}.${locale}\t${m.subject}`);
    if (!m.html.includes(`<html lang="${locale}"`)) errors.push(`${letter}.${locale}: html lang is not ${locale}`);
    if (locale !== 'uk' && /[\u0400-\u04FF]/.test(`${m.subject}\n${m.text}\n${m.html}`)) errors.push(`${letter}.${locale}: Cyrillic in a non-uk letter`);
  }
}
writeFileSync(resolve(out, 'index.txt'), `${index.join('\n')}\n`, 'utf8');
if (files !== 24) errors.push(`expected 24 letters, rendered ${files}`);
console.log(`rendered ${files} letters into ${out}`);
if (errors.length) {
  for (const e of errors) console.error(`FAIL ${e}`);
  process.exit(1);
}
console.log('self-check OK: 24 files, lang = locale, no Cyrillic in en/es/fr');
