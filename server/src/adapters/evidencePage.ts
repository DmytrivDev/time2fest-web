/**
 * Does an official page really name this video (SPEC-21b)? Ring 3. Only an https page of `OFFICIAL_SITES` is asked, no
 * redirect is followed, nothing of the page is kept: the answer is one boolean, and any doubt (timeout, status, size) is
 * «no» — the proposal then waits for the owner. It keeps a wrong or tricked agent from publishing through a bare link.
 */
import { isOfficialEvidence } from '../domain/live/autopilot';

const TIMEOUT_MS = 8_000;
const MAX_BYTES = 3 * 1024 * 1024;

export type EvidenceCheck = (url: string, videoId: string) => Promise<boolean>;

export function createEvidenceCheck(fetchImpl: typeof fetch = fetch): EvidenceCheck {
  return async (url, videoId) => {
    if (!isOfficialEvidence(url)) return false;
    try {
      const res = await fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'text/html' } });
      if (!res.ok || !res.body) return false;
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        size += chunk.byteLength;
        if (size > MAX_BYTES) return false;
        chunks.push(chunk);
      }
      return Buffer.concat(chunks).toString('utf8').includes(videoId);
    } catch {
      return false;
    }
  };
}
