/**
 * Support contact ports: the captcha check of the public contact form. The adapter (`adapters/turnstile.ts`) calls
 * Cloudflare Turnstile `siteverify`; tests inject a fake. The token is never logged.
 */
export type CaptchaVerdict = 'ok' | 'failed' | 'unavailable';

export interface CaptchaVerifier {
  /** `ok` = the token is valid for our site key; `failed` = refused; `unavailable` = the check could not run. */
  verify(token: string, remoteIp?: string): Promise<CaptchaVerdict>;
}
