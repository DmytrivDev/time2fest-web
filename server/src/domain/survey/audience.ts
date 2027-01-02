/** Who gets which questions and which letter (owner decision 2027-01-01). Pure. */
import type { SurveyGroup } from '@time2fest/contracts';
import type { ConsentMailLocale } from '../../mail/templates/passPurchaseConsent';

export interface SurveyPerson {
  stamps: number;
  /** Bought a pass that is still theirs; a gifted or streamer pass does not count. */
  bought: boolean;
  /** Has a gifted pass (a streamer's one too) that is still theirs. */
  gifted?: boolean;
  /** Any pass ever, a gifted or refunded one too. */
  anyPass: boolean;
}

export function surveyGroupOf(p: SurveyPerson): SurveyGroup {
  if (p.bought) return 'pass';
  return !p.anyPass && p.stamps <= 1 ? 'quiet' : 'active';
}

/** `gift` - the letter about the card and the pass; the others ask for the survey. `gifted` - the letter `pass` for those who were given the pass. */
export const LETTERS = ['quiet', 'pass', 'gifted', 'active', 'gift'] as const;
export type Letter = (typeof LETTERS)[number];

export function getsLetter(letter: Letter, p: SurveyPerson): boolean {
  if (letter === 'pass') return p.bought && p.stamps >= 2;
  if (letter === 'gifted') return p.gifted === true && !p.bought && p.stamps >= 2;
  if (letter === 'quiet') return !p.anyPass && p.stamps <= 1;
  return !p.anyPass && p.stamps >= 2;
}

const SPANISH = new Set('ES MX AR CO PE VE CL EC GT CU BO DO HN PY SV NI CR PA UY PR GQ'.split(' '));
const FRENCH = new Set('FR MC SN CI ML BF NE TG BJ GA CG CD GN HT MQ GP RE GF NC PF PM WF YT BL MF'.split(' '));

/** The language of the purchase; without one - of the country in the profile, where one of ours is the main one; else English. */
export function letterLocale(orderLocale: string | null, country: string | null): ConsentMailLocale {
  if (orderLocale === 'uk' || orderLocale === 'en' || orderLocale === 'es' || orderLocale === 'fr') return orderLocale;
  const iso = (country ?? '').toUpperCase();
  return iso === 'UA' ? 'uk' : SPANISH.has(iso) ? 'es' : FRENCH.has(iso) ? 'fr' : 'en';
}
