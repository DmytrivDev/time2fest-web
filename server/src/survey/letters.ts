/**
 * The one-time letters after the celebration (owner decision 2027-01-01), run by `ops letters:*` only - no job sends them.
 * Without `apply` nothing goes out: the answer is how many accounts would get the letter, by language. With it each account is
 * claimed first, so a second run never repeats a letter; a letter the provider did not take is released and the run stops.
 * `sample` sends one letter per language to the support address, with the owner's own link. The log and the answer name no address.
 */
import { SURVEY_ID } from '@time2fest/contracts';
import { getsLetter, letterLocale, type Letter } from '../domain/survey/audience';
import type { MailMessage, MailService } from '../mail/ports';
import { newYearMemoryMail } from '../mail/templates/newYearMemory';
import { orderMailId, type ConsentMailLocale } from '../mail/templates/passPurchaseConsent';
import { LETTER_REPLY_TO } from '../mail/templates/plainLetter';
import { surveyMail } from '../mail/templates/survey';
import type { RightsDb } from '../rights/ports';
import { claimedOf, claimMail, peopleOf, personOf, releaseMail, settleMail, type PersonRow } from './store';

export interface LettersDeps {
  db(): Promise<RightsDb>;
  mail: MailService;
  from: string;
  siteUrl: string;
  /** The owner's account: never a recipient, the samples are written as if to it. */
  ownerId: string | null;
  cityOf(): Promise<(eventId: string, locale: ConsentMailLocale) => string | undefined>;
  /** A pause between letters (the provider takes a few a second). */
  pause?(): Promise<void>;
  /** Distinguishes one sample run from the next: the provider drops a repeated id. */
  now(): number;
}

export const campaignOf = (letter: Letter): string => (letter === 'gift' ? `gift:${SURVEY_ID}` : `survey:${SURVEY_ID}`);

export interface LettersResult {
  letter: Letter;
  /** By language, those already written to excluded. */
  waiting: Record<string, number>;
  already: number;
  sent: number;
  failed: number;
  stopped: boolean;
}

export function createLetters(deps: LettersDeps) {
  const compose = (letter: Letter, p: PersonRow, locale: ConsentMailLocale, id: string, to: string, cityOf: Awaited<ReturnType<LettersDeps['cityOf']>>): MailMessage => {
    const common = { id, from: deps.from, to, locale, name: p.nick, siteUrl: deps.siteUrl };
    // The link tells the survey whether the pass was bought; a sample of `pass` goes to the owner, whose pass is a gift.
    if (letter !== 'gift') return surveyMail({ ...common, group: letter === 'gifted' ? 'pass' : letter, pass: letter === 'pass', stamps: p.stamps });
    return newYearMemoryMail({ ...common, cities: p.events.flatMap((e) => cityOf(e, locale) ?? []) });
  };

  return {
    async send(letter: Letter, options: { apply: boolean; exclude: readonly string[]; limit: number }, onPerson?: (line: string) => void): Promise<LettersResult> {
      const db = await deps.db();
      const campaign = campaignOf(letter);
      const claimed = await claimedOf(db, campaign);
      const out = new Set([...options.exclude, ...(deps.ownerId ? [deps.ownerId] : [])]);
      const all = (await peopleOf(db)).filter((p) => getsLetter(letter, p) && !out.has(p.id));
      const people = all.filter((p) => !claimed.has(p.id)).slice(0, options.limit);
      const result: LettersResult = { letter, waiting: {}, already: all.filter((p) => claimed.has(p.id)).length, sent: 0, failed: 0, stopped: false };
      for (const p of people) {
        const locale = letterLocale(p.orderLocale, p.country);
        result.waiting[locale] = (result.waiting[locale] ?? 0) + 1;
        onPerson?.(`${p.id} ${locale} stamps=${p.stamps} country=${p.country ?? '-'}`);
      }
      if (!options.apply) return result;
      const cityOf = await deps.cityOf();
      for (const p of people) {
        if (!(await claimMail(db, campaign, p.id, deps.now()))) continue;
        const locale = letterLocale(p.orderLocale, p.country);
        const res = await deps.mail.send(compose(letter, p, locale, orderMailId(campaign, p.id), p.email, cityOf));
        if (res.ok) {
          await settleMail(db, campaign, p.id, 'sent');
          result.sent += 1;
        } else if (res.reason === 'recipient') {
          await settleMail(db, campaign, p.id, 'recipient');
          result.failed += 1;
        } else {
          await releaseMail(db, campaign, p.id);
          result.stopped = true;
          break;
        }
        await deps.pause?.();
      }
      return result;
    },

    async sample(letter: Letter): Promise<{ sent: number; to: string }> {
      const owner = deps.ownerId ? await personOf(await deps.db(), deps.ownerId) : null;
      if (!owner) throw new Error('letters: no owner account on this server');
      const cityOf = await deps.cityOf();
      let sent = 0;
      for (const locale of ['uk', 'en', 'es', 'fr'] as const) {
        const res = await deps.mail.send(compose(letter, owner, locale, orderMailId(`sample:${letter}:${locale}`, String(deps.now())), LETTER_REPLY_TO, cityOf));
        if (res.ok) sent += 1;
        await deps.pause?.();
      }
      return { sent, to: LETTER_REPLY_TO };
    },
  };
}
