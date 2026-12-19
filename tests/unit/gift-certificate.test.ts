/**
 * SPEC-26 AC-24: the gift certificate PDF — real text in the site language, the giver's signature, the link as a Link
 * annotation (QR and text), a greeting without a name when there is none. `T2F_CERT_OUT=<dir>` also writes the uk and en samples there.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { inflateSync } from 'node:zlib';
import uk from '@/messages/uk.json';
import en from '@/messages/en.json';
import { buildCertificate, wrapText, type CertificateTexts } from '@/lib/gift/certificate';
import { certificateTexts } from '@/lib/gift/certificateTexts';

const fontDir = path.resolve(__dirname, '../../public/brand/fonts');
// Base64: jsdom's ArrayBuffer is another realm, pdf-lib's type check would refuse it.
const file = (name: string): string => fs.readFileSync(path.join(fontDir, name)).toString('base64');
const fonts = { regular: file('manrope-cert-500.ttf'), bold: file('manrope-cert-800.ttf') };
const background = fs.readFileSync(path.resolve(__dirname, '../../public/gift/cert-bg.jpg')).toString('base64');
const LINK = 'https://time2fest.com/uk/gift/#AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCd';

type Messages = typeof uk;
const textsOf = (m: Messages, name?: string): CertificateTexts =>
  certificateTexts((key: string, values?: Record<string, string>) => {
    let v: unknown = m;
    for (const k of key.split('.')) v = (v as Record<string, unknown>)[k];
    return String(v).replace(/\{(\w+)\}/g, (_, k: string) => values?.[k] ?? '');
  }, name);

/** All content streams of the PDF, inflated — to look for annotations and the URI. */
function raw(bytes: Uint8Array): string {
  const s = Buffer.from(bytes).toString('latin1');
  let out = s;
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const end = s.indexOf('endstream', m.index);
    try {
      out += inflateSync(Buffer.from(s.slice(m.index + m[0].length, end), 'latin1')).toString(
        'latin1',
      );
    } catch {
      // not deflated
    }
  }
  return out;
}

describe('gift certificate PDF', () => {
  it('builds uk with a greeting, the signature and a Link annotation to the gift URL', async () => {
    const bytes = await buildCertificate({
      texts: textsOf(uk, 'Таня'),
      signature: 'Мама й тато',
      link: LINK,
      locale: 'uk',
      fonts,
      background,
    });
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
    const body = raw(bytes);
    expect(body).toContain('/Subtype /Link');
    expect(body).toContain(`/URI (${LINK})`);
    expect(body.match(/\/Subtype \/Link/g)!.length).toBeGreaterThanOrEqual(2);
    if (process.env.T2F_CERT_OUT)
      fs.writeFileSync(path.join(process.env.T2F_CERT_OUT, 'gift-certificate-uk.pdf'), bytes);
  });

  it('builds en without a name (greeting without a name)', async () => {
    const texts = textsOf(en as unknown as Messages);
    expect(texts.hello).toBe('Hey there!');
    const bytes = await buildCertificate({
      texts,
      signature: 'Alex',
      link: LINK.replace('/uk', ''),
      locale: 'en',
      fonts,
      background,
    });
    expect(bytes.length).toBeGreaterThan(10_000);
    if (process.env.T2F_CERT_OUT)
      fs.writeFileSync(path.join(process.env.T2F_CERT_OUT, 'gift-certificate-en.pdf'), bytes);
  });

  it('wraps by words', () => {
    const font = { widthOfTextAtSize: (s: string) => s.length } as never;
    expect(wrapText('aa bb cc', font, 1, 5)).toEqual(['aa bb', 'cc']);
  });
});
