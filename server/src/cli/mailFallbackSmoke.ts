/**
 * `pnpm --dir server mail:fallback-smoke -- --to <address>` (SPEC-22b): жива перевірка запасного каналу пошти.
 * Запускати ЛИШЕ за словом оркестратора (справжній лист), у контейнері сервера на вузлі.
 *
 * Надсилає ОДИН лист лише через запасний канал (`mailFallbackTransport`: Cloudflare Email Sending API, коли задано
 * `T2F_CF_ACCOUNT_ID` і `T2F_CF_EMAIL_TOKEN`, інакше `SMTP_FALLBACK_*`) — без основного, без черги й лічильників.
 *
 * Вивід — один рядок: `mail-fallback-smoke: ok <kind>` або `mail-fallback-smoke: error <code>`. Ніколи не друкує
 * адресу, токен чи тіло відповіді. Коди виходу: 0 ok, 2 відмова (немає запасного, погані аргументи), 1 збій.
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MailMessage, MailTransportResult } from '../mail/ports';
import { DEFAULT_MAIL_FROM, DEFAULT_MAIL_REPLY_TO } from '../registries/env';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ADDRESS = /^[^\s@<>",]+@[^\s@<>",]+\.[^\s@<>",]+$/;

/** `--to <address>` або `--to=<address>`; `null`, якщо немає чи не схоже на адресу. */
export function toArg(argv: readonly string[]): string | null {
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!;
    const v = a === '--to' ? argv[i + 1] : a.startsWith('--to=') ? a.slice(5) : undefined;
    if (v !== undefined) return ADDRESS.test(v) ? v : null;
  }
  return null;
}

export function smokeMessage(to: string, from: string): MailMessage {
  const id = randomUUID();
  return {
    id,
    to,
    subject: 'Time2Fest: mail fallback check',
    text: 'Time2Fest fallback mail channel check. No action needed.',
    html: '<p>Time2Fest fallback mail channel check. No action needed.</p>',
    class: 'other',
    headers: { From: from, 'Auto-Submitted': 'auto-generated', 'X-Entity-Ref-ID': id, 'Message-ID': `<${id}@mail.time2fest.com>` },
  };
}

export interface FallbackSmokePorts {
  fallback?: { kind: string; transport: { send(m: MailMessage): Promise<MailTransportResult>; close(): void } };
  from: string;
}

export async function runMailFallbackSmoke(ports: FallbackSmokePorts, argv: readonly string[], out: (line: string) => void): Promise<number> {
  const say = (s: string) => out(`mail-fallback-smoke: ${s}`);
  const to = toArg(argv);
  if (to === null) {
    say('error bad-args');
    return 2;
  }
  if (!ports.fallback) {
    say('error no-fallback');
    return 2;
  }
  try {
    const res = await ports.fallback.transport.send(smokeMessage(to, ports.from));
    if (res.ok) {
      say(`ok ${ports.fallback.kind}`);
      return 0;
    }
    say(`error ${res.err.code ?? 'failed'}${res.err.responseCode !== undefined ? ` ${res.err.responseCode}` : ''}`);
    return 1;
  } catch {
    say('error failed');
    return 1;
  } finally {
    ports.fallback.transport.close();
  }
}

async function main(): Promise<number> {
  const envFile = path.join(serverDir, '.env.local');
  if (process.env.DATABASE_URI === undefined && fs.existsSync(envFile)) process.loadEnvFile(envFile);
  const { mailFallbackTransport } = await import('../adapters/mailFallback');
  const env = process.env;
  const replyTo = env.T2F_MAIL_REPLY_TO !== undefined && env.T2F_MAIL_REPLY_TO !== '' ? env.T2F_MAIL_REPLY_TO : DEFAULT_MAIL_REPLY_TO;
  const from = env.T2F_MAIL_FROM !== undefined && env.T2F_MAIL_FROM !== '' ? env.T2F_MAIL_FROM : DEFAULT_MAIL_FROM;
  const fallback = mailFallbackTransport(env, replyTo);
  return runMailFallbackSmoke({ ...(fallback ? { fallback } : {}), from }, process.argv.slice(2), (l) => process.stdout.write(`${l}\n`));
}

const isEntry = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  main().then(
    (code) => process.exit(code),
    (err: unknown) => {
      process.stdout.write(`mail-fallback-smoke: error ${err instanceof Error ? err.name : 'failed'}\n`);
      process.exit(1);
    },
  );
}
