/**
 * Лист із проханням пройти опитування (рішення власника 2027-01-01): простий текст, як лист від людини. Три групи: `quiet` - є
 * акаунт, без паса, 0-1 штамп; `pass` - купили пас і мають від двох штампів; `active` - від двох штампів без паса.
 * Власникам паса лист каже й про подарунки на `/my-gifts/`. Строку відповіді немає (обидва рішення - власник, 2027-01-02).
 * Посилання спільне для всіх з такою самою кількістю штампів і пасом (`surveyHashOf`), входу не просить; відповісти можна анонімно. Надсилання - лише після «так» власника.
 */
import { SURVEY_GROUPS, surveyHashOf, type SurveyGroup } from '@time2fest/contracts';
import type { MailMessage } from '../ports';
import { consentMailLocale, sitePage, type ConsentMailLocale } from './passPurchaseConsent';
import { plainLetter, ukPlural } from './plainLetter';

export interface SurveyMailInput {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly locale?: string | null | undefined;
  readonly name?: string | null | undefined;
  readonly group: SurveyGroup;
  readonly stamps: number;
  /** Bought the pass. With the group `pass` and `false` the pass was a gift: no thanks for buying it. */
  readonly pass: boolean;
  readonly siteUrl: string;
}

interface Words {
  subject: Record<SurveyGroup, string>;
  hello(name: string): string;
  intro: { quiet: string; active(n: number): string; pass(n: number): string };
  /** Only to `pass`: what is on `/my-gifts/`, how to get there, the label of its link. Everybody here has two stamps or more. */
  gifts: { list: string; how: string; link: string };
  ask: Record<SurveyGroup, string>;
  anonymous: string;
  link: string;
  thanks: string;
  why: string;
}

const hi = (word: string, end: string) => (name: string) => `${word}${name ? `, ${name}` : ''}${end}`;

const WORDS: Record<ConsentMailLocale, Words> = {
  uk: {
    subject: { quiet: 'Що нам покращити в Time2Fest?', active: 'Як тобі Новий рік на Time2Fest?', pass: 'Твої подарунки за Новий рік готові' },
    hello: hi('Привіт', '!'),
    intro: {
      quiet: 'У тебе є акаунт на Time2Fest, але, схоже, свято в нас не затримало тебе надовго. Нам важливо зрозуміти чому, щоб наступного разу зробити краще.',
      active: (n) => `Ми разом зустріли 2027 рік, і у твоєму паспорті ${n} ${ukPlural(n, 'штамп', 'штампи', 'штампів')}. Дякуємо, що ти з нами!`,
      pass: (n) => `Ми разом зустріли 2027 рік, і у твоєму паспорті ${n} ${ukPlural(n, 'штамп', 'штампи', 'штампів')}. Дякуємо, що ти з нами, і окремо дякуємо за Новорічний пас: він допомагає нам рухатись далі.`,
    },
    gifts: {
      list: [
        'Твої подарунки вже на сайті:',
        '- плакат із твоїм шляхом у двох стилях, його можна надрукувати;',
        '- іменне посвідчення «Перший сезон»;',
        '- картка, щоб показати друзям;',
        '- наступний Новий рік, 2027/28: твій пас діятиме й тоді, доплачувати не треба.',
      ].join('\n'),
      how: 'Щоб їх забрати, увійди з цією самою поштою.',
      link: 'Мої подарунки',
    },
    ask: {
      quiet: 'Розкажи, будь ласка, що не сподобалось. Це кілька запитань на дві хвилини.',
      active: 'Розкажи, будь ласка, що сподобалось, а що варто змінити. Це кілька запитань на дві хвилини.',
      pass: 'І одне прохання. Оціни, будь ласка, Time2Fest: що сподобалось, а що варто змінити. Це кілька запитань на дві хвилини.',
    },
    anonymous: 'Якщо захочеш, відповідь буде анонімною: на сторінці досить поставити галочку. Без входу на сайт вона анонімна завжди.',
    link: 'Відповісти на запитання',
    thanks: 'Дякуємо!\nКоманда Time2Fest',
    why: 'Пишемо, бо в тебе є акаунт на Time2Fest. Щоб відписатися, відповідай на цей лист словом «стоп», і ми більше не писатимемо.',
  },
  en: {
    subject: { quiet: 'What should we improve at Time2Fest?', active: 'How was your New Year at Time2Fest?', pass: 'Your New Year gifts are ready' },
    hello: hi('Hi', '!'),
    intro: {
      quiet: 'You have a Time2Fest account, but it looks like our celebration did not keep you for long. We would like to understand why, so we can do better next time.',
      active: (n) => `We welcomed 2027 together, and your passport has ${n} ${n === 1 ? 'stamp' : 'stamps'}. Thank you for being with us!`,
      pass: (n) => `We welcomed 2027 together, and your passport has ${n} ${n === 1 ? 'stamp' : 'stamps'}. Thank you for being with us, and a special thank you for getting the New Year Pass: it helps us keep going.`,
    },
    gifts: {
      list: [
        'Your gifts are already on the site:',
        '- a poster of your journey in two styles, ready to print;',
        '- a “First season” card with your name;',
        '- a card to show your friends;',
        '- the next New Year, 2027/28: your Pass will work then too, with nothing more to pay.',
      ].join('\n'),
      how: 'To get them, sign in with this same email.',
      link: 'My gifts',
    },
    ask: {
      quiet: 'Please tell us what you did not like. It is a few questions, about two minutes.',
      active: 'Please tell us what you liked and what we should change. It is a few questions, about two minutes.',
      pass: 'And one request. Please rate Time2Fest: what you liked and what we should change. It is a few questions, about two minutes.',
    },
    anonymous: 'Your answer can be anonymous if you like: just tick the box on the page. If you are not signed in, it is always anonymous.',
    link: 'Answer the questions',
    thanks: 'Thank you!\nThe Time2Fest team',
    why: 'We are writing because you have a Time2Fest account. To unsubscribe, reply “stop” and we will not write again.',
  },
  es: {
    subject: { quiet: '¿Qué deberíamos mejorar en Time2Fest?', active: '¿Qué tal tu Año Nuevo en Time2Fest?', pass: 'Tus regalos de Año Nuevo están listos' },
    hello: (name) => `¡Hola${name ? `, ${name}` : ''}!`,
    intro: {
      quiet: 'Tienes una cuenta en Time2Fest, pero parece que nuestra celebración no te enganchó por mucho tiempo. Nos gustaría entender por qué, para hacerlo mejor la próxima vez.',
      active: (n) => `Recibimos 2027 juntos y tu pasaporte tiene ${n} ${n === 1 ? 'sello' : 'sellos'}. ¡Gracias por estar con nosotros!`,
      pass: (n) => `Recibimos 2027 juntos y tu pasaporte tiene ${n} ${n === 1 ? 'sello' : 'sellos'}. Gracias por estar con nosotros y, en especial, por conseguir el Pase de Año Nuevo: nos ayuda a seguir adelante.`,
    },
    gifts: {
      list: [
        'Tus regalos ya están en el sitio:',
        '- un póster de tu recorrido en dos estilos, listo para imprimir;',
        '- un carné «Primera temporada» con tu nombre;',
        '- una tarjeta para enseñar a tus amigos;',
        '- el próximo Año Nuevo, 2027/28: tu Pase también servirá entonces, sin pagar nada más.',
      ].join('\n'),
      how: 'Para recogerlos, inicia sesión con este mismo correo.',
      link: 'Mis regalos',
    },
    ask: {
      quiet: 'Cuéntanos, por favor, qué no te gustó. Son unas pocas preguntas, unos dos minutos.',
      active: 'Cuéntanos, por favor, qué te gustó y qué deberíamos cambiar. Son unas pocas preguntas, unos dos minutos.',
      pass: 'Y te pedimos una cosa. Valora Time2Fest, por favor: qué te gustó y qué deberíamos cambiar. Son unas pocas preguntas, unos dos minutos.',
    },
    anonymous: 'Si quieres, tu respuesta será anónima: basta con marcar la casilla en la página. Si no has iniciado sesión, siempre es anónima.',
    link: 'Responder a las preguntas',
    thanks: '¡Gracias!\nEl equipo de Time2Fest',
    why: 'Te escribimos porque tienes una cuenta en Time2Fest. Para darte de baja, responde «stop» a este correo y no volveremos a escribirte.',
  },
  fr: {
    subject: { quiet: 'Que devrions-nous améliorer sur Time2Fest\u00a0?', active: 'Comment s’est passé ton Nouvel An sur Time2Fest\u00a0?', pass: 'Tes cadeaux du Nouvel An sont prêts' },
    hello: hi('Bonjour', '\u00a0!'),
    intro: {
      quiet: 'Tu as un compte Time2Fest, mais il semble que notre fête n’ait pas su te garder longtemps. Nous aimerions comprendre pourquoi, pour faire mieux la prochaine fois.',
      active: (n) => `Nous avons fêté 2027 ensemble et ton passeport compte ${n} ${n === 1 ? 'tampon' : 'tampons'}. Merci d’être avec nous\u00a0!`,
      pass: (n) => `Nous avons fêté 2027 ensemble et ton passeport compte ${n} ${n === 1 ? 'tampon' : 'tampons'}. Merci d’être avec nous, et un merci tout particulier pour ton Pass Nouvel An\u00a0: il nous aide à continuer.`,
    },
    gifts: {
      list: [
        'Tes cadeaux sont déjà sur le site\u00a0:',
        '- une affiche de ton parcours en deux styles, prête à imprimer\u00a0;',
        '- une carte «\u00a0Première saison\u00a0» à ton nom\u00a0;',
        '- une carte à montrer à tes amis\u00a0;',
        '- le prochain Nouvel An, 2027/28\u00a0: ton Pass sera encore valable, sans rien payer de plus.',
      ].join('\n'),
      how: 'Pour les récupérer, connecte-toi avec cette même adresse e-mail.',
      link: 'Mes cadeaux',
    },
    ask: {
      quiet: 'Dis-nous, s’il te plaît, ce qui ne t’a pas plu. Ce sont quelques questions, environ deux minutes.',
      active: 'Dis-nous, s’il te plaît, ce qui t’a plu et ce que nous devrions changer. Ce sont quelques questions, environ deux minutes.',
      pass: 'Et une demande. Note Time2Fest, s’il te plaît\u00a0: ce qui t’a plu et ce que nous devrions changer. Ce sont quelques questions, environ deux minutes.',
    },
    anonymous: 'Si tu veux, ta réponse sera anonyme\u00a0: il suffit de cocher la case sur la page. Sans connexion au site, elle est toujours anonyme.',
    link: 'Répondre aux questions',
    thanks: 'Merci\u00a0!\nL’équipe Time2Fest',
    why: 'Nous t’écrivons car tu as un compte Time2Fest. Pour te désabonner, réponds «\u00a0stop\u00a0» à cet e-mail et nous ne t’écrirons plus.',
  },
};

export function surveyMail(input: SurveyMailInput): MailMessage {
  const locale = consentMailLocale(input.locale);
  const w = WORDS[locale];
  const { group } = input;
  if (!SURVEY_GROUPS.includes(group)) throw new Error('survey mail: unknown group');
  return plainLetter(input, locale, w.subject[group], [
    w.hello((input.name ?? '').trim().slice(0, 40)),
    group === 'quiet' ? w.intro.quiet : w.intro[group === 'pass' && !input.pass ? 'active' : group](input.stamps),
    ...(group === 'pass' ? [w.gifts.list, w.gifts.how, { label: w.gifts.link, url: sitePage(input.siteUrl, locale, '/my-gifts/') }] : []),
    w.ask[group],
    w.anonymous,
    { label: w.link, url: `${sitePage(input.siteUrl, locale, '/survey/')}${surveyHashOf(input.pass, input.stamps)}` },
    w.thanks,
    w.why,
  ]);
}
