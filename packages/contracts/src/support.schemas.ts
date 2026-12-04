/** Zod wire schema of the support contact form (`POST /api/support/contact`). Server and tests only. */
import { z } from 'zod';
import { SUPPORT_LOCALES, SUPPORT_MESSAGE_MAX, SUPPORT_MESSAGE_MIN, SUPPORT_TOPICS } from './support';

/** Trimmed, ≤ 254 chars, a plain address (no whitespace, CR/LF, quotes or angle brackets — nothing that can break a header). */
const email = z.string().trim().max(254).pipe(z.email());

export const supportContactBody = z
  .object({
    email,
    topic: z.enum(SUPPORT_TOPICS),
    message: z.string().trim().min(SUPPORT_MESSAGE_MIN).max(SUPPORT_MESSAGE_MAX),
    locale: z.enum(SUPPORT_LOCALES),
    website: z.string().max(200).optional(),
    elapsedMs: z.number().int().min(0).max(86_400_000),
  })
  .strict();
export type SupportContactBodyParsed = z.infer<typeof supportContactBody>;
