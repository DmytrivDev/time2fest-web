/**
 * SPEC-19 W47 ([П-12], AC-62, FR-PRIV-02): the opaque unsubscribe token of a reminder letter. Pure (node:crypto only):
 * the key is passed in, never read from the environment here.
 *
 * Token = base64url(iv(12) | gcmTag(16) | AES-256-GCM({s: subject, p: 'reminders', v: 1})). The URL shows no email, id
 * or name; any change of the token (or a token made with another key) decodes to `null`. A fresh random iv makes two
 * tokens of one subject differ, so they are not a stable identifier either.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

const PURPOSE = 'reminders';
const VERSION = 1;
const IV_LEN = 12;
const TAG_LEN = 16;
/** A real token is a few dozen bytes; anything longer is refused before decrypting. */
const MAX_TOKEN_LEN = 512;

/** The 32-byte key of the unsubscribe tokens: HMAC-SHA256(auth secret, label), like the email pepper. */
export function unsubscribeKeyOf(authSecret: string): Buffer {
  return createHmac('sha256', authSecret).update('t2f:unsub:v1').digest();
}

export const encodeUnsubscribe = (subject: string, key: Buffer): string => sealSubject(subject, PURPOSE, key);

/** The subject of a valid token, or `null` for any malformed, tampered or foreign one. Never throws. */
export const decodeUnsubscribe = (token: string, key: Buffer): string | null => openSubject(token, PURPOSE, key);

/** The same sealed token for another link of a letter: its own key and its own purpose (`domain/survey/link.ts`). */
export function sealSubject(subject: string, purpose: string, key: Buffer): string {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify({ s: subject, p: purpose, v: VERSION }), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

export function openSubject(token: string, purpose: string, key: Buffer): string | null {
  if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_LEN || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  try {
    const raw = Buffer.from(token, 'base64url');
    if (raw.length <= IV_LEN + TAG_LEN) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, IV_LEN));
    decipher.setAuthTag(raw.subarray(IV_LEN, IV_LEN + TAG_LEN));
    const plain = Buffer.concat([decipher.update(raw.subarray(IV_LEN + TAG_LEN)), decipher.final()]).toString('utf8');
    const v = JSON.parse(plain) as { s?: unknown; p?: unknown; v?: unknown };
    return v.p === purpose && v.v === VERSION && typeof v.s === 'string' && v.s !== '' ? v.s : null;
  } catch {
    return null;
  }
}
