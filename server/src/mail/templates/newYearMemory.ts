/**
 * Разовий лист після свята (рішення власника 2027-01-01): людям з акаунтом, двома й більше штампами й без паса. Мовою
 * сайту (uk/en/es/fr): скільки Нових років зустріли, міста, безплатна картка й Новорічний пас до 14 січня.
 * Простий текст без оформлення й картинок - як лист від людини, щоб не потрапити в «Промоакції» (власник, того ж дня).
 * Відписка - відповіддю «стоп» на support@: лист разовий, окремого списку розсилки немає. Текст затвердив власник;
 * надсилання - лише після його «так».
 */
import type { MailMessage } from '../ports';
import { esc } from './layout';
import { consentMailLocale, sitePage, type ConsentMailLocale } from './passPurchaseConsent';

export interface NewYearMemoryInput {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly locale?: string | null | undefined;
  /** Ім'я з профілю; порожнє - вітання без імені. */
  readonly name?: string | null | undefined;
  /** Міста штампів мовою листа, у порядку півночей. */
  readonly cities: readonly string[];
  readonly siteUrl: string;
}

const DOMAIN = 'mail.time2fest.com';
const REPLY_TO = 'support@time2fest.com';
/** Скільки міст названо в реченні; решта - «та інші». */
const CITIES = 4;

interface Words {
  subject(n: number): string;
  hello(name: string): string;
  inPassport(n: number): string;
  and: string;
  others: string;
  gift: string;
  card: string;
  pass: string;
  buy: string;
  support: string;
  thanks: string;
  team: string;
  why: string;
}

const uk = (n: number, one: string, few: string, many: string): string => ({ one, few, many, other: many, zero: many, two: few })[new Intl.PluralRules('uk').select(n)];

const hi = (word: string, end: string) => (name: string) => `${word}${name ? `, ${name}` : ''}${end}`;

const WORDS: Record<ConsentMailLocale, Words> = {
  uk: {
    subject: (n) => `Твої Нові роки 2027: ${n} за одне свято`,
    hello: hi('Привіт', '!'),
    inPassport: (n) => `Ми разом зустріли 2027 рік. У твоєму паспорті ${n} ${uk(n, 'штамп', 'штампи', 'штампів')}`,
    and: 'та',
    others: 'та інші',
    gift: 'На згадку про це в нас є подарунок: картка з твоїми Новими роками й прапорами. Вона безплатна, її можна зберегти або показати друзям.',
    card: 'Забрати картку',
    pass: 'А ще до 14 січня можна оформити Новорічний пас. Він коштує $7, один раз і без підписки. У ньому твій шлях на мапі світу, плакат із цим шляхом для друку, позначка «Перший сезон» назавжди й наступний Новий рік, 2027/28.',
    buy: 'Що в пасі',
    support: 'Якщо хочеш забрати ці подарунки або просто підтримати нас і дати можливість рухатись далі, будемо дуже вдячні.',
    thanks: 'Дякуємо, що ти з нами!',
    team: 'Команда Time2Fest',
    why: 'Пишемо, бо в тебе є акаунт на Time2Fest. Щоб відписатися, відповідай на цей лист словом «стоп», і ми більше не писатимемо.',
  },
  en: {
    subject: (n) => `Your New Years 2027: ${n} in one celebration`,
    hello: hi('Hi', '!'),
    inPassport: (n) => `We welcomed 2027 together. Your passport has ${n} ${n === 1 ? 'stamp' : 'stamps'}`,
    and: 'and',
    others: 'and more',
    gift: 'We have a gift for you to remember it by: a card with your New Years and their flags. It is free, and you can keep it or show it to friends.',
    card: 'Get my card',
    pass: 'You can also get the New Year Pass until 14 January. It costs $7, paid once, with no subscription. Inside are your journey on the world map, a poster of that journey to print, the “First season” badge, yours forever, and the next New Year, 2027/28.',
    buy: 'What the Pass gives',
    support: 'If you would like these gifts, or simply want to support us and help us keep going, we will be very grateful.',
    thanks: 'Thank you for being with us!',
    team: 'The Time2Fest team',
    why: 'We are writing because you have a Time2Fest account. To unsubscribe, reply “stop” and we will not write again.',
  },
  es: {
    subject: (n) => `Tus Años Nuevos 2027: ${n} en una sola fiesta`,
    hello: (name) => `¡Hola${name ? `, ${name}` : ''}!`,
    inPassport: (n) => `Recibimos 2027 juntos. Tu pasaporte tiene ${n} ${n === 1 ? 'sello' : 'sellos'}`,
    and: 'y',
    others: 'y más',
    gift: 'Tenemos un regalo para que lo recuerdes: una tarjeta con tus Años Nuevos y sus banderas. Es gratis, y puedes guardarla o enseñársela a tus amigos.',
    card: 'Obtener mi tarjeta',
    pass: 'Además, hasta el 14 de enero puedes conseguir el Pase de Año Nuevo. Cuesta 7 $, un solo pago y sin suscripción. Incluye tu recorrido en el mapa del mundo, un póster de ese recorrido para imprimir, la insignia «Primera temporada», tuya para siempre, y el próximo Año Nuevo, 2027/28.',
    buy: 'Qué incluye el pase',
    support: 'Si quieres estos regalos, o simplemente apoyarnos y ayudarnos a seguir adelante, te lo agradeceremos mucho.',
    thanks: '¡Gracias por estar con nosotros!',
    team: 'El equipo de Time2Fest',
    why: 'Te escribimos porque tienes una cuenta en Time2Fest. Para darte de baja, responde «stop» a este correo y no volveremos a escribirte.',
  },
  fr: {
    subject: (n) => `Tes Nouvel An 2027\u00a0: ${n} en une seule fête`,
    hello: hi('Bonjour', '\u00a0!'),
    inPassport: (n) => `Nous avons fêté 2027 ensemble. Ton passeport compte ${n} ${n === 1 ? 'tampon' : 'tampons'}`,
    and: 'et',
    others: 'et d’autres',
    gift: 'Nous avons un cadeau pour t’en souvenir\u00a0: une carte avec tes Nouvel An et leurs drapeaux. Elle est gratuite, tu peux la garder ou la montrer à tes amis.',
    card: 'Récupérer ma carte',
    pass: 'Et jusqu’au 14 janvier, tu peux obtenir le Pass Nouvel An. Il coûte 7\u00a0$, en une fois et sans abonnement. Il comprend ton parcours sur la carte du monde, une affiche de ce parcours à imprimer, le badge «\u00a0Première saison\u00a0», à toi pour toujours, et le prochain Nouvel An, 2027/28.',
    buy: 'Ce que contient le Pass',
    support: 'Si tu veux ces cadeaux, ou simplement nous soutenir et nous aider à continuer, nous t’en serons très reconnaissants.',
    thanks: 'Merci d’être avec nous\u00a0!',
    team: 'L’équipe Time2Fest',
    why: 'Nous t’écrivons car tu as un compte Time2Fest. Pour te désabonner, réponds «\u00a0stop\u00a0» à cet e-mail et nous ne t’écrirons plus.',
  },
};

/** «Токіо та Дубай» · «Токіо, Дубай, Київ, Париж та інші»: міста без повторів, у порядку півночей. */
function cityLine(cities: readonly string[], w: Words): string {
  const all = [...new Set(cities)];
  if (all.length > CITIES) return `${all.slice(0, CITIES).join(', ')} ${w.others}`;
  return all.length < 2 ? (all[0] ?? '') : `${all.slice(0, -1).join(', ')} ${w.and} ${all.at(-1)}`;
}

export function newYearMemoryMail(input: NewYearMemoryInput): MailMessage {
  const locale = consentMailLocale(input.locale);
  const w = WORDS[locale];
  const n = input.cities.length;
  const card = sitePage(input.siteUrl, locale, '/passport/#card');
  const pass = sitePage(input.siteUrl, locale, '/pass/');
  const link = (label: string, url: string) => ({ label, url });
  // Абзац - рядок або рядок із посиланням у кінці.
  const parts: readonly (string | { label: string; url: string })[] = [
    w.hello((input.name ?? '').trim().slice(0, 40)),
    `${w.inPassport(n)}: ${cityLine(input.cities, w)}.`,
    w.gift,
    link(w.card, card),
    w.pass,
    link(w.buy, pass),
    w.support,
    `${w.thanks}\n${w.team}`,
    w.why,
  ];
  const colon = locale === 'fr' ? '\u00a0:' : ':';
  const text = parts.map((p) => (typeof p === 'string' ? p : `${p.label}${colon} ${p.url}`)).join('\n\n');
  // HTML - ті самі абзаци без стилів: посилання натискаються в кожній пошті.
  const html = `<!DOCTYPE html><html lang="${locale}"><head><meta charset="utf-8"></head><body>${parts
    .map((p) => `<p>${typeof p === 'string' ? esc(p).replace('\n', '<br>') : `${esc(p.label)}${colon} <a href="${esc(p.url)}">${esc(p.url)}</a>`}</p>`)
    .join('')}</body></html>`;
  return {
    id: input.id,
    to: input.to,
    subject: w.subject(n),
    text,
    html,
    class: 'other',
    headers: {
      From: input.from,
      'Reply-To': REPLY_TO,
      'List-Unsubscribe': `<mailto:${REPLY_TO}?subject=stop>`,
      'Resend-Idempotency-Key': input.id,
      'X-Entity-Ref-ID': input.id,
      'Message-ID': `<${input.id}@${DOMAIN}>`,
    },
  };
}
