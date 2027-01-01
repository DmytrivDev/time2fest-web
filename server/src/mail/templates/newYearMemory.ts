/**
 * Разовий лист після свята (рішення власника 2027-01-01): людям з акаунтом, двома й більше штампами й без паса. Мовою
 * сайту (uk/en/es/fr): скільки Нових років зустріли, міста й прапори, безплатна картка й Новорічний пас до 14 січня.
 * Персональні дані - лише штампи самої людини, без імені й ніка. Текст затвердив власник; надсилання - лише після його «так».
 */
import type { MailMessage } from '../ports';
import { esc, footerLink, MAIL_COLORS, MAIL_FONT, mailButton, mailFrame, mailH1, mailKicker, mailP } from './layout';
import { consentMailLocale, sitePage, type ConsentMailLocale } from './passPurchaseConsent';
import { flagUrl } from './reminder';

export interface NewYearMemoryInput {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly locale?: string | null | undefined;
  /** Штампи в порядку півночей; `city` - мовою листа, `iso` - ISO 3166-1 alpha-2. */
  readonly stamps: readonly { readonly city: string; readonly iso: string }[];
  readonly unsubscribeUrl: string;
  readonly siteUrl: string;
}

const DOMAIN = 'mail.time2fest.com';
/** Скільки міст названо в реченні; решта - «та інші». */
const CITIES = 4;
/** Скільки прапорів у листі; решта - «+N». */
const FLAGS = 16;

interface Words {
  subject(n: number): string;
  pre: string;
  kicker: string;
  h1: string;
  inPassport(n: number): string;
  and: string;
  others: string;
  gift: string;
  card: string;
  pass: string;
  perks: readonly string[];
  support: string;
  buy: string;
  thanks: string;
  team: string;
  why: string;
  off: string;
  privacy: string;
}

const uk = (n: number, one: string, few: string, many: string): string => ({ one, few, many, other: many, zero: many, two: few })[new Intl.PluralRules('uk').select(n)];

const WORDS: Record<ConsentMailLocale, Words> = {
  uk: {
    subject: (n) => `Твої Нові роки 2027: ${n} за одне свято`,
    pre: 'На згадку про це в нас є для тебе подарунок.',
    kicker: 'Новий рік 2027',
    h1: 'Ми разом зустріли 2027 рік',
    inPassport: (n) => `У твоєму паспорті ${n} ${uk(n, 'штамп', 'штампи', 'штампів')}`,
    and: 'та',
    others: 'та інші',
    gift: 'На згадку про це в нас є подарунок: картка з твоїми Новими роками й прапорами. Вона безплатна, її можна зберегти або показати друзям.',
    card: 'Забрати картку',
    pass: 'А ще до 14 січня можна оформити Новорічний пас. Він коштує $7, один раз і без підписки. У ньому:',
    perks: ['твій шлях на мапі світу;', 'плакат із цим шляхом для друку;', 'позначка «Перший сезон» назавжди;', 'наступний Новий рік, 2027/28, уже в ціні.'],
    support: 'Якщо хочеш забрати ці подарунки або просто підтримати нас і дати можливість рухатись далі, будемо дуже вдячні.',
    buy: 'Оформити пас',
    thanks: 'Дякуємо, що ти з нами!',
    team: 'Команда Time2Fest',
    why: 'Цей лист прийшов, бо в тебе є акаунт на Time2Fest і штампи Нового року 2027.',
    off: 'Відписатися від таких листів',
    privacy: 'Приватність',
  },
  en: {
    subject: (n) => `Your New Years 2027: ${n} in one celebration`,
    pre: 'We have a gift for you to remember it by.',
    kicker: 'New Year 2027',
    h1: 'We welcomed 2027 together',
    inPassport: (n) => `Your passport has ${n} ${n === 1 ? 'stamp' : 'stamps'}`,
    and: 'and',
    others: 'and more',
    gift: 'We have a gift for you to remember it by: a card with your New Years and their flags. It is free, and you can keep it or show it to friends.',
    card: 'Get my card',
    pass: 'You can also get the New Year Pass until 14 January. It costs $7, paid once, with no subscription. Inside:',
    perks: ['your journey on the world map;', 'a poster of that journey to print;', 'the “First season” badge, yours forever;', 'the next New Year, 2027/28, already included.'],
    support: 'If you would like these gifts, or simply want to support us and help us keep going, we will be very grateful.',
    buy: 'Get the Pass',
    thanks: 'Thank you for being with us!',
    team: 'The Time2Fest team',
    why: 'You got this letter because you have a Time2Fest account with New Year 2027 stamps.',
    off: 'Unsubscribe from letters like this',
    privacy: 'Privacy',
  },
  es: {
    subject: (n) => `Tus Años Nuevos 2027: ${n} en una sola fiesta`,
    pre: 'Tenemos un regalo para que lo recuerdes.',
    kicker: 'Año Nuevo 2027',
    h1: 'Recibimos 2027 juntos',
    inPassport: (n) => `Tu pasaporte tiene ${n} ${n === 1 ? 'sello' : 'sellos'}`,
    and: 'y',
    others: 'y más',
    gift: 'Tenemos un regalo para que lo recuerdes: una tarjeta con tus Años Nuevos y sus banderas. Es gratis, y puedes guardarla o enseñársela a tus amigos.',
    card: 'Obtener mi tarjeta',
    pass: 'Además, hasta el 14 de enero puedes conseguir el Pase de Año Nuevo. Cuesta 7 $, un solo pago y sin suscripción. Incluye:',
    perks: ['tu recorrido en el mapa del mundo;', 'un póster de ese recorrido para imprimir;', 'la insignia «Primera temporada», tuya para siempre;', 'el próximo Año Nuevo, 2027/28, ya incluido.'],
    support: 'Si quieres estos regalos, o simplemente apoyarnos y ayudarnos a seguir adelante, te lo agradeceremos mucho.',
    buy: 'Conseguir el pase',
    thanks: '¡Gracias por estar con nosotros!',
    team: 'El equipo de Time2Fest',
    why: 'Recibes este correo porque tienes una cuenta de Time2Fest con sellos del Año Nuevo 2027.',
    off: 'Darme de baja de estos correos',
    privacy: 'Privacidad',
  },
  fr: {
    subject: (n) => `Tes Nouvel An 2027 : ${n} en une seule fête`,
    pre: 'Nous avons un cadeau pour t’en souvenir.',
    kicker: 'Nouvel An 2027',
    h1: 'Nous avons fêté 2027 ensemble',
    inPassport: (n) => `Ton passeport compte ${n} ${n === 1 ? 'tampon' : 'tampons'}`,
    and: 'et',
    others: 'et d’autres',
    gift: 'Nous avons un cadeau pour t’en souvenir : une carte avec tes Nouvel An et leurs drapeaux. Elle est gratuite, tu peux la garder ou la montrer à tes amis.',
    card: 'Récupérer ma carte',
    pass: 'Et jusqu’au 14 janvier, tu peux obtenir le Pass Nouvel An. Il coûte 7 $, en une fois et sans abonnement. Il comprend :',
    perks: ['ton parcours sur la carte du monde ;', 'une affiche de ce parcours à imprimer ;', 'le badge « Première saison », à toi pour toujours ;', 'le prochain Nouvel An, 2027/28, déjà inclus.'],
    support: 'Si tu veux ces cadeaux, ou simplement nous soutenir et nous aider à continuer, nous t’en serons très reconnaissants.',
    buy: 'Obtenir le Pass',
    thanks: 'Merci d’être avec nous !',
    team: 'L’équipe Time2Fest',
    why: 'Tu reçois cet e-mail car tu as un compte Time2Fest avec des tampons du Nouvel An 2027.',
    off: 'Me désabonner de ces e-mails',
    privacy: 'Confidentialité',
  },
};

/** «Токіо і Дубай» · «Токіо, Дубай, Київ, Париж та інші»: міста без повторів, у порядку півночей. */
function cityLine(cities: readonly string[], w: Words): string {
  const all = [...new Set(cities)];
  if (all.length > CITIES) return `${all.slice(0, CITIES).join(', ')} ${w.others}`;
  return all.length < 2 ? (all[0] ?? '') : `${all.slice(0, -1).join(', ')} ${w.and} ${all.at(-1)}`;
}

export function newYearMemoryMail(input: NewYearMemoryInput): MailMessage {
  const locale = consentMailLocale(input.locale);
  const w = WORDS[locale];
  const n = input.stamps.length;
  const lead = `${w.inPassport(n)}: ${cityLine(input.stamps.map((s) => s.city), w)}.`;
  const card = sitePage(input.siteUrl, locale, '/passport/#card');
  const pass = sitePage(input.siteUrl, locale, '/pass/');
  const privacy = sitePage(input.siteUrl, locale, '/privacy/');
  const subject = w.subject(n);
  const isos = [...new Set(input.stamps.map((s) => s.iso.toLowerCase()))];
  const flags = isos
    .slice(0, FLAGS)
    .map((iso) => `<img src="${esc(flagUrl(input.siteUrl, iso))}" width="36" height="36" alt="" style="display:inline-block;width:36px;height:36px;border:0;border-radius:50%;margin:0 6px 8px 0;vertical-align:middle">`)
    .join('');
  const more = isos.length > FLAGS ? `<span class="m" style="font:bold 15px/36px ${MAIL_FONT};color:${MAIL_COLORS.muted}">+${isos.length - FLAGS}</span>` : '';
  const perks = w.perks
    .map(
      (p) =>
        `<tr><td width="22" valign="top" style="padding:0 0 8px;font:bold 16px/24px ${MAIL_FONT};color:${MAIL_COLORS.red}">•</td>` +
        `<td class="t" valign="top" style="padding:0 0 8px;font:16px/24px ${MAIL_FONT};color:${MAIL_COLORS.text}">${esc(p)}</td></tr>`,
    )
    .join('');
  const gap = (h: number) => `<div style="height:${h}px;line-height:${h}px;font-size:0">&nbsp;</div>`;
  const html = mailFrame({
    locale,
    title: subject,
    preheader: w.pre,
    siteUrl: input.siteUrl,
    bodyHtml:
      mailKicker(w.kicker) +
      gap(8) +
      mailH1(w.h1) +
      mailP(esc(lead)) +
      `<div style="padding:2px 0 8px">${flags}${more}</div>` +
      mailP(esc(w.gift)) +
      mailButton(card, w.card) +
      gap(26) +
      mailP(esc(w.pass)) +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${perks}</table>` +
      gap(6) +
      mailP(esc(w.support)) +
      mailButton(pass, w.buy) +
      gap(24) +
      `<p class="t" style="margin:0;color:${MAIL_COLORS.text}">${esc(w.thanks)}<br>${esc(w.team)}</p>`,
    footerHtml: `${esc(w.why)}<br><span style="display:block;padding-top:6px">${footerLink(privacy, w.privacy)} &nbsp;·&nbsp; ${footerLink(input.unsubscribeUrl, w.off)}</span>`,
  });
  const text = [w.h1, '', lead, '', w.gift, `${w.card}: ${card}`, '', w.pass, ...w.perks.map((p) => `- ${p}`), '', w.support, `${w.buy}: ${pass}`, '', w.thanks, w.team, '', w.why, `${w.off}: ${input.unsubscribeUrl}`].join('\n');
  return {
    id: input.id,
    to: input.to,
    subject,
    text,
    html,
    class: 'other',
    headers: {
      From: input.from,
      'List-Unsubscribe': `<${input.unsubscribeUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      'Resend-Idempotency-Key': input.id,
      'X-Entity-Ref-ID': input.id,
      'Message-ID': `<${input.id}@${DOMAIN}>`,
    },
  };
}
