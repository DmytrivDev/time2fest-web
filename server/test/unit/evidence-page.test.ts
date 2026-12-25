import { describe, expect, it, vi } from 'vitest';
import { createEvidenceCheck } from '../../src/adapters/evidencePage';

const page = (body: string, status = 200) => vi.fn(async () => new Response(body, { status })) as unknown as typeof fetch;
const URL_OK = 'https://www.sydneynewyearseve.com/live';

describe('evidence page', () => {
  it('yes only when an official https page names the video', async () => {
    expect(await createEvidenceCheck(page('<iframe src="https://www.youtube.com/embed/abcdefghijk">'))(URL_OK, 'abcdefghijk')).toBe(true);
    expect(await createEvidenceCheck(page('<p>soon</p>'))(URL_OK, 'abcdefghijk')).toBe(false);
    expect(await createEvidenceCheck(page('abcdefghijk', 404))(URL_OK, 'abcdefghijk')).toBe(false);
    expect(await createEvidenceCheck((async () => Promise.reject(new Error('down'))) as unknown as typeof fetch)(URL_OK, 'abcdefghijk')).toBe(false);
  });
  it('never asks another host, plain http or a local address', async () => {
    const f = page('abcdefghijk');
    for (const u of ['https://example.com/', 'http://www.sydneynewyearseve.com/', 'https://127.0.0.1/', 'https://sydneynewyearseve.com.evil.net/']) expect(await createEvidenceCheck(f)(u, 'abcdefghijk')).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });
});
