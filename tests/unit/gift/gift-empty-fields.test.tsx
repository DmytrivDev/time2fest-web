/**
 * SPEC-26, owner 2026-12-19: the friend's name and the giver's signature are both optional. For every combination
 * (name yes/no × signature yes/no): the greeting is natural (with the name or the no-name line, never «, привіт!»),
 * and without a signature there is no «Від» anywhere — the certificate PDF, the friend page and the «gift is ready»
 * panel. Also: an empty signature no longer blocks the payment start.
 */
import fs from 'node:fs';
import path from 'node:path';
import { act, fireEvent, screen } from '@testing-library/react';
import { PDFPage } from 'pdf-lib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gift, GiftPublic } from '@time2fest/contracts';
import { GiftClaim } from '@/components/gift/GiftClaim';
import { GiftNoticeCard } from '@/components/gift/GiftReady';
import { ok } from '@/lib/api/result';
import { setServicesForTest } from '@/lib/api/services';
import { buildCertificate } from '@/lib/gift/certificate';
import { certificateTexts } from '@/lib/gift/certificateTexts';
import uk from '@/messages/uk.json';
import { giftStartOf } from '@/stores/pass';
import { renderWithApp } from '../_support/render';

const CASES = [
  { name: 'Таня', signature: 'Мама й тато' },
  { name: 'Таня', signature: undefined },
  { name: undefined, signature: 'Мама й тато' },
  { name: undefined, signature: undefined },
] as const;
const label = (c: (typeof CASES)[number]) =>
  `${c.name ? 'name' : 'no name'} × ${c.signature ? 'signature' : 'no signature'}`;

/** A well-formed 43-char gift token (base64url), not a secret. */
const TOKEN = 'Ab'.repeat(21) + 'C';
const tr = (key: string, values?: Record<string, string>): string => {
  let v: unknown = uk;
  for (const k of key.split('.')) v = (v as Record<string, unknown>)[k];
  return String(v).replace(/\{(\w+)\}/g, (_, k: string) => values?.[k] ?? '');
};
const fontDir = path.resolve(__dirname, '../../../public');
const b64 = (rel: string) => fs.readFileSync(path.join(fontDir, rel)).toString('base64');

async function pdfWith(name?: string, signature?: string) {
  const texts = certificateTexts(tr, name);
  const bytes = await buildCertificate({
    texts,
    signature,
    link: `https://time2fest.com/uk/gift/#${TOKEN}`,
    locale: 'uk',
    fonts: {
      regular: b64('brand/fonts/manrope-cert-500.ttf'),
      bold: b64('brand/fonts/manrope-cert-800.ttf'),
    },
    background: b64('gift/cert-bg.jpg'),
  });
  return { texts, bytes };
}

describe('gift without a name and/or a signature (owner 2026-12-19)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('payment starts with any combination: empty fields are simply not sent', () => {
    expect(giftStartOf({ recipientName: ' ', signature: '' })).toEqual({});
    expect(giftStartOf({ recipientName: 'Таня', signature: ' ' })).toEqual({
      recipientName: 'Таня',
    });
    expect(giftStartOf({ recipientName: '', signature: 'Мама' })).toEqual({ signature: 'Мама' });
  });

  for (const c of CASES) {
    it(`certificate: ${label(c)}`, async () => {
      const draw = vi.spyOn(PDFPage.prototype, 'drawText');
      const { texts, bytes } = await pdfWith(c.name, c.signature);
      expect(texts.hello).toBe(c.name ? 'Таня, лови подарунок!' : 'Лови подарунок!');
      expect(texts.hello.startsWith(',')).toBe(false);
      const drawn = draw.mock.calls.map(([s]) => s);
      expect(drawn).toContain(texts.hello);
      expect(drawn.includes(texts.from)).toBe(Boolean(c.signature));
      expect(drawn.includes('Мама й тато')).toBe(Boolean(c.signature));
      expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
      // The background is one JPEG; the whole file stays small.
      expect(bytes.length).toBeLessThan(200_000);
    });

    it(`friend page: ${label(c)}`, async () => {
      const pub: GiftPublic = {
        status: 'ready',
        locale: 'uk',
        ...(c.name ? { recipientName: c.name } : {}),
        ...(c.signature ? { signature: c.signature } : {}),
      };
      const restore = setServicesForTest({
        checkout: { giftLookup: async () => ok(pub) } as never,
      });
      window.history.replaceState(null, '', `/gift/#${TOKEN}`);
      renderWithApp(<GiftClaim />);
      await act(async () => undefined);
      await screen.findByRole('heading', { name: tr('gift.claim.title') });
      expect(screen.getByText(c.name ? 'Таня, лови подарунок!' : 'Лови подарунок!')).toBeTruthy();
      expect(Boolean(screen.queryByText(/^Від:/))).toBe(Boolean(c.signature));
      expect(Boolean(screen.queryByText('Мама й тато'))).toBe(Boolean(c.signature));
      // «Що дає пас» under the ticket: the pass features, no «buy» action - this is a gift.
      fireEvent.click(screen.getByRole('button', { name: tr('gift.claim.perks') }));
      const dialog = await screen.findByRole('dialog');
      expect(dialog.querySelector('[data-window="O-GIFT-PERKS"]')).not.toBeNull();
      expect(dialog.textContent).not.toContain(tr('offers.getPass'));
      restore();
    });

    it(`«gift is ready» panel: ${label(c)}`, () => {
      const gift: Gift = {
        id: 'g1',
        orderId: 'o1',
        status: 'ready',
        locale: 'uk',
        createdAt: 1,
        refunded: false,
        link: `https://time2fest.com/uk/gift/#${TOKEN}`,
        ...(c.name ? { recipientName: c.name } : {}),
        ...(c.signature ? { signature: c.signature } : {}),
      };
      renderWithApp(<GiftNoticeCard gift={gift} onHide={() => undefined} />);
      expect(Boolean(screen.queryByText('Для: Таня'))).toBe(Boolean(c.name));
      expect(Boolean(screen.queryByText('Від: Мама й тато'))).toBe(Boolean(c.signature));
      expect(screen.queryByText(/^Від:\s*$/)).toBeNull();
    });
  }
});
