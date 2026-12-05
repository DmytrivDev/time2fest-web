/**
 * Shared letter frame C «Аркуш» (owner choice 2026-12-05, package 6): black page around, the letter is a white card,
 * «Time2Fest» as text with the small «celebrate the world» (no logo image, no background images: both may not load).
 * Light body, red buttons, big code digits. Only the site's own look: Arial, tokens of `styles/tokens.css`.
 * Tables and inline styles only (mail clients ignore external CSS); the `<style>` block adds the phone layout and the
 * dark-scheme tweaks where the client honours it.
 */
export const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export type MailLocale = 'uk' | 'en' | 'es' | 'fr';

/** A supported letter language, else `en`. */
export const mailLocaleOf = (l: string | null | undefined): MailLocale => (l === 'uk' || l === 'en' || l === 'es' || l === 'fr' ? l : 'en');

export const MAIL_COLORS = {
  dark: '#121214',
  surface: '#1A1A1D',
  raised: '#232327',
  border: '#303036',
  coral: '#F94A51',
  red: '#D93A41',
  yellow: '#FCE286',
  text: '#1b1b1f',
  muted: '#6b6b73',
  page: '#f4f4f6',
  line: '#e6e6ec',
  plate: '#FFF8DC',
  plateLine: '#F3E3A0',
  footer: '#9C9CA6',
} as const;
const C = MAIL_COLORS;
export const MAIL_FONT = 'Arial,Helvetica,sans-serif';
const F = MAIL_FONT;

/** Red button (table-wrapped so Outlook keeps the fill). */
export function mailButton(href: string, label: string, opts: { full?: boolean } = {}): string {
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${opts.full ? ' width="100%"' : ''} class="${opts.full ? '' : 'btnw'}"><tr>` +
    `<td align="center" bgcolor="${C.red}" style="background:${C.red};border-radius:8px">` +
    `<a href="${esc(href)}" style="display:block;padding:13px 22px;font:bold 15px/20px ${F};color:#ffffff;text-decoration:none;border-radius:8px">${esc(label)}</a>` +
    '</td></tr></table>'
  );
}

/** Heading, paragraph, muted paragraph (arguments are already-escaped HTML except `mailH1`). */
export const mailH1 = (s: string): string => `<div class="h1 t" style="font:bold 26px/32px ${F};color:${C.text};padding:0 0 14px">${esc(s)}</div>`;
export const mailP = (html: string): string => `<p class="t" style="margin:0 0 14px;color:${C.text}">${html}</p>`;
export const mailMuted = (html: string): string => `<p class="m" style="margin:0 0 10px;font-size:14px;line-height:20px;color:${C.muted}">${html}</p>`;
export const mailLink = (href: string, label: string): string => `<a href="${esc(href)}" style="color:${C.red}">${esc(label)}</a>`;

/** The code in big digits (`code` is digits only, still escaped). */
export function mailCodeBox(code: string): string {
  return (
    `<table role="presentation" class="box" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page};border:1px solid ${C.line};border-radius:12px;margin:6px 0 20px"><tr>` +
    `<td align="center" style="padding:22px 12px"><div class="code t" style="font:bold 42px/48px ${F};letter-spacing:10px;color:${C.text};padding-left:10px">${esc(code)}</div></td></tr></table>`
  );
}

/** Key/value rows (both escaped here unless the value is passed as `{ html }`). */
export function mailKv(rows: readonly (readonly [string, string | { html: string }])[]): string {
  return (
    `<table role="presentation" class="kv" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border-top:1px solid ${C.line}">` +
    rows
      .map(
        ([k, v]) =>
          `<tr><td class="k m" width="38%" valign="top" style="padding:10px 12px 10px 0;border-bottom:1px solid ${C.line};font:14px/20px ${F};color:${C.muted}">${esc(k)}</td>` +
          `<td class="t" valign="top" style="padding:10px 0;border-bottom:1px solid ${C.line};font:bold 15px/20px ${F};color:${C.text}">${typeof v === 'string' ? esc(v) : v.html}</td></tr>`,
      )
      .join('') +
    '</table>'
  );
}

export const mailQuote = (text: string): string =>
  `<table role="presentation" class="box" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 10px;background:${C.page};border-left:3px solid ${C.red};border-radius:0 8px 8px 0"><tr><td class="t" style="padding:12px 14px;font:15px/22px ${F};color:${C.text}">${esc(text)}</td></tr></table>`;

export const mailKicker = (s: string): string => `<div style="font:bold 12px/16px ${F};letter-spacing:2px;text-transform:uppercase;color:${C.red}">${esc(s)}</div>`;

const TAGLINES: Record<MailLocale, string> = {
  uk: 'Time2Fest · Новий рік по всьому світу',
  en: 'Time2Fest · New Year around the world',
  es: 'Time2Fest · Año Nuevo en todo el mundo',
  fr: 'Time2Fest · le Nouvel An autour du monde',
};

export interface MailFrameInput {
  readonly locale: string;
  /** Already-escaped HTML of the body. */
  readonly bodyHtml: string;
  /** Already-escaped HTML of the extra footer lines (reason, links), under the tagline. */
  readonly footerHtml?: string;
  readonly title?: string;
  /** Hidden preview line some clients show next to the subject. */
  readonly preheader?: string;
  /** Site root for the wordmark link. */
  readonly siteUrl?: string;
  /** Code letters carry no link at all (AC-36: a code mail has no link): the wordmark is plain text. */
  readonly noLinks?: boolean;
}

export function mailFrame(input: MailFrameInput): string {
  const site = input.siteUrl ?? 'https://time2fest.com';
  const tag = TAGLINES[input.locale as MailLocale] ?? TAGLINES.en;
  const style = `<style>
  body{margin:0;padding:0;-webkit-text-size-adjust:100%}
  a{color:${C.red}}
  @media (max-width:620px){
    .outer{padding:0!important}
    .card{border-radius:0!important}
    .px{padding-left:20px!important;padding-right:20px!important}
    .h1{font-size:24px!important;line-height:30px!important}
    .big{font-size:52px!important;line-height:56px!important}
    .code{font-size:34px!important;letter-spacing:6px!important}
    .btnw{width:100%!important}
    .kv td{display:block!important;width:100%!important;padding:2px 0!important}
    .kv .k{padding-top:10px!important;border-bottom:0!important}
  }
  @media (prefers-color-scheme:dark){
    .card,.lite{background:${C.surface}!important}
    .t{color:#ECECEF!important}
    .m{color:#B4B4BC!important}
    .box{background:${C.raised}!important;border-color:${C.border}!important}
    .code{color:${C.yellow}!important}
    .big-l{color:${C.coral}!important}
  }
</style>`;
  return (
    `<!doctype html><html lang="${esc(input.locale)}"><head><meta charset="utf-8">` +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting">' +
    '<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">' +
    `<title>${esc(input.title ?? 'Time2Fest')}</title>${style}</head>` +
    `<body class="bg" style="margin:0;padding:0;background:${C.dark}">` +
    (input.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(input.preheader)}</div>` : '') +
    `<table role="presentation" class="bg" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.dark}" style="background:${C.dark}"><tr><td align="center" class="outer" style="padding:24px 12px">` +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">' +
    `<tr><td class="px" style="padding:6px 32px 20px"><div style="text-align:left">${input.noLinks ? `<span style="font:bold 24px/26px ${F};letter-spacing:0.5px;color:${C.coral}">Time2Fest</span>` : `<a href="${esc(site)}/" style="text-decoration:none;font:bold 24px/26px ${F};letter-spacing:0.5px;color:${C.coral}">Time2Fest</a>`}` +
    `<div style="font:13px/18px ${F};color:${C.yellow};padding-top:2px">celebrate the world</div></div></td></tr>` +
    `<tr><td class="px card t" bgcolor="#ffffff" style="background:#ffffff;padding:30px 32px 32px;font:16px/24px ${F};color:${C.text};border-radius:12px">${input.bodyHtml}</td></tr>` +
    `<tr><td class="px" style="padding:22px 32px 8px"><div style="font:bold 13px/20px ${F};color:${C.footer}">${esc(tag)}</div>` +
    (input.footerHtml ? `<div style="font:12px/18px ${F};color:${C.footer};padding-top:6px">${input.footerHtml}</div>` : '') +
    '</td></tr></table></td></tr></table></body></html>'
  );
}

/** A footer link in the footer colour. */
export const footerLink = (href: string, label: string): string => `<a href="${esc(href)}" style="color:${C.footer};text-decoration:underline">${esc(label)}</a>`;
