/**
 * Shared letter frame for the letters that need a header, a button and a footer (SPEC-19 reminder letter). Only the
 * site's own look: Arial, the brand red of `styles/tokens.css` (`--color-primary-fill`), a white card on a light ground.
 * Tables and inline styles only (mail clients ignore classes and external CSS).
 */
export const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const BRAND = '#D93A41';

export function mailButton(href: string, label: string): string {
  return (
    `<a href="${esc(href)}" style="display:inline-block;background:${BRAND};color:#ffffff;text-decoration:none;font-weight:bold;` +
    `font-size:15px;line-height:20px;padding:10px 20px;border-radius:8px">${esc(label)}</a>`
  );
}

export interface MailFrameInput {
  readonly locale: string;
  /** Already-escaped HTML of the body. */
  readonly bodyHtml: string;
  /** Already-escaped HTML of the grey footer. */
  readonly footerHtml: string;
}

export function mailFrame(input: MailFrameInput): string {
  return (
    `<!doctype html><html lang="${esc(input.locale)}"><body style="margin:0;padding:0;background:#f4f4f6">` +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f6"><tr><td align="center" style="padding:24px 12px">' +
    '<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:#ffffff;border-radius:12px;font-family:Arial,Helvetica,sans-serif;color:#1b1b1f">' +
    `<tr><td style="padding:20px 28px;border-bottom:1px solid #ececf0;font-size:20px;font-weight:bold;color:${BRAND}">Time2Fest</td></tr>` +
    `<tr><td style="padding:24px 28px;font-size:16px;line-height:24px">${input.bodyHtml}</td></tr>` +
    `<tr><td style="padding:16px 28px 24px;border-top:1px solid #ececf0;font-size:12px;line-height:18px;color:#6b6b73">${input.footerHtml}</td></tr>` +
    '</table></td></tr></table></body></html>'
  );
}
