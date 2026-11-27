/**
 * Chat configuration (SPEC-15 [П-5], [А7]). Pure parse of `T2F_CHAT_CONFIG` (JSON, partial, deep) over the
 * `CHAT_DEFAULTS` of `@time2fest/contracts`, so sim and server use the same constants (AC-49). Any value <= 0
 * (slow mode: < 0) is refused naming the field (AC-55). `greetingsCounter` is plain data read by a later phase.
 */
import { CHAT_DEFAULTS } from '@time2fest/contracts';
import { z } from 'zod';

export interface GreetingsCounterConfig {
  enabled: boolean;
  maxLen: number;
  threshold: number;
  windowMs: number;
  spanMs: number;
}

export interface ChatConfig {
  sendIntervalMs: number;
  roomsPer10Min: number;
  roomWindowMs: number;
  reactionsPerMin: number;
  /** 0 = no slow mode. */
  slowModeSeconds: number;
  historyLimit: number;
  greetingsCounter: GreetingsCounterConfig;
}

export const CHAT_CONFIG_DEFAULTS: ChatConfig = {
  sendIntervalMs: CHAT_DEFAULTS.sendIntervalMs,
  roomsPer10Min: CHAT_DEFAULTS.roomsPer10Min,
  roomWindowMs: CHAT_DEFAULTS.roomWindowMs,
  reactionsPerMin: CHAT_DEFAULTS.reactionsPerMin,
  slowModeSeconds: CHAT_DEFAULTS.slowModeSeconds,
  historyLimit: CHAT_DEFAULTS.historyLimit,
  greetingsCounter: { enabled: true, maxLen: 30, threshold: 4, windowMs: 60_000, spanMs: 600_000 },
};

const posInt = z.number().int().positive();

const OverrideSchema = z
  .object({
    sendIntervalMs: posInt,
    roomsPer10Min: posInt,
    roomWindowMs: posInt,
    reactionsPerMin: posInt,
    slowModeSeconds: z.number().int().min(0).max(3600),
    historyLimit: posInt.max(200),
    greetingsCounter: z
      .object({ enabled: z.boolean(), maxLen: posInt, threshold: posInt, windowMs: posInt, spanMs: posInt })
      .partial()
      .strict(),
  })
  .partial()
  .strict();

export type ChatConfigResult = { ok: true; config: ChatConfig } | { ok: false; failing: string[] };

const NAME = 'T2F_CHAT_CONFIG';

/** Defaults with the JSON override merged in; empty or absent → the defaults; invalid → the failing fields. */
export function parseChatConfig(json: string | undefined): ChatConfigResult {
  if (json === undefined || json.trim() === '') return { ok: true, config: CHAT_CONFIG_DEFAULTS };
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, failing: [NAME] };
  }
  const parsed = OverrideSchema.safeParse(raw);
  if (!parsed.success) {
    const keys = new Set(
      parsed.error.issues.map((i) => {
        // An unknown key reports the parent path with the key list: name the key itself.
        const extra = i.code === 'unrecognized_keys' ? i.keys : [];
        return [NAME, ...i.path.map(String), ...extra].join('.');
      }),
    );
    return { ok: false, failing: [...keys].sort() };
  }
  const { greetingsCounter, ...rest } = parsed.data;
  return {
    ok: true,
    config: {
      ...CHAT_CONFIG_DEFAULTS,
      ...rest,
      greetingsCounter: { ...CHAT_CONFIG_DEFAULTS.greetingsCounter, ...greetingsCounter },
    },
  };
}
