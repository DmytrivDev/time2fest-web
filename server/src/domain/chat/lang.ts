/** Message language heuristic (SPEC-15 AC-12): script + frequent words, no network, no AI. Returns BCP 47 or `und`. */
const WORDS: Record<string, readonly string[]> = {
  uk: ['і', 'та', 'не', 'що', 'це', 'як', 'на', 'з', 'до', 'ми', 'ви', 'дуже', 'новим', 'роком', 'друзі', 'привіт', 'україна', 'щасливого', 'вітаю'],
  ru: ['и', 'не', 'что', 'это', 'как', 'на', 'мы', 'вы', 'очень', 'новым', 'годом', 'друзья', 'привет', 'с', 'в', 'всех', 'ты'],
  en: ['the', 'and', 'is', 'to', 'of', 'happy', 'new', 'year', 'everyone', 'you', 'we', 'hello', 'from', 'in', 'it', 'for', 'this', 'are'],
  es: ['el', 'la', 'los', 'de', 'que', 'y', 'feliz', 'año', 'nuevo', 'todos', 'hola', 'con', 'por', 'una', 'es', 'amigos'],
  fr: ['le', 'la', 'les', 'de', 'et', 'bonne', 'année', 'tous', 'bonjour', 'je', 'vous', 'nous', 'est', 'un', 'une', 'pour', 'avec'],
  de: ['der', 'die', 'das', 'und', 'ist', 'frohes', 'neues', 'jahr', 'alle', 'hallo', 'wir', 'ich', 'nicht', 'ein', 'mit'],
  it: ['il', 'lo', 'gli', 'che', 'felice', 'anno', 'nuovo', 'tutti', 'ciao', 'buon', 'sono', 'per', 'con', 'una', 'auguri'],
  pt: ['o', 'os', 'que', 'feliz', 'ano', 'novo', 'todos', 'olá', 'ola', 'você', 'nós', 'com', 'uma', 'para', 'não', 'amigos'],
  pl: ['i', 'nie', 'to', 'się', 'szczęśliwego', 'nowego', 'roku', 'wszystkim', 'cześć', 'jest', 'na', 'w', 'z'],
};
const LATIN = ['en', 'es', 'fr', 'de', 'it', 'pt', 'pl'] as const;
const CYRILLIC = ['uk', 'ru'] as const;

const RE = {
  cyr: /[Ѐ-ӿ]/g,
  lat: /[A-Za-zÀ-ɏ]/g,
  cjk: /[一-鿿]/g,
  kana: /[぀-ヿ]/g,
  hang: /[가-힯]/g,
  grk: /[Ͱ-Ͽ]/g,
  deva: /[ऀ-ॿ]/g,
  thai: /[฀-๿]/g,
};
const count = (s: string, re: RegExp): number => (s.match(re) ?? []).length;

function best(text: string, candidates: readonly string[]): string {
  const tokens = text.toLowerCase().match(/[\p{L}']+/gu) ?? [];
  let top = '';
  let topScore = 0;
  for (const lang of candidates) {
    const set = new Set(WORDS[lang]);
    let score = 0;
    for (const t of tokens) if (set.has(t)) score++;
    if (score > topScore) {
      top = lang;
      topScore = score;
    }
  }
  return top;
}

export function detectLang(text: string): string {
  const s = text.normalize('NFC');
  const cyr = count(s, RE.cyr);
  const lat = count(s, RE.lat);
  // Right-to-left scripts are not detected (und) by design.
  if (count(s, RE.kana) > 0) return 'ja';
  if (count(s, RE.hang) > 0) return 'ko';
  if (count(s, RE.cjk) > 0) return 'zh';
  if (count(s, RE.grk) > 0) return 'el';
  if (count(s, RE.deva) > 0) return 'hi';
  if (count(s, RE.thai) > 0) return 'th';
  if (cyr + lat === 0) return 'und';
  if (cyr >= lat) {
    if (/[іїєґІЇЄҐ]/.test(s)) return 'uk';
    if (/[ыэъёЫЭЪЁ]/.test(s)) return 'ru';
    return best(s, CYRILLIC) || 'und';
  }
  // Letters only Turkish uses here (a Turkish greeting was taken for Polish, 29.12.2026).
  if (/[ığşİ]/.test(s)) return 'tr';
  const w = best(s, LATIN);
  if (w) return w;
  if (/[ñ¿¡]/i.test(s)) return 'es';
  if (/[ąćęłńśźż]/i.test(s)) return 'pl';
  if (/[çœ]/i.test(s)) return 'fr';
  return 'und';
}
