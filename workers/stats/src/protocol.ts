// What the edge Worker and the counter object say to each other. Types and constants only: the edge bundles this file.

/** One isolate's counts since its last delivery. No address, user agent or hash: only counts and HyperLogLog registers. */
export interface AddBody {
  /** Kyiv day the counts belong to. */
  day: string;
  /** Epoch minute → visits. */
  minutes: Record<string, number>;
  /** ISO country (`XX` - unknown) → visits and `[register, rank, register, rank, …]`. */
  countries: Record<string, { v: number; r: number[] }>;
  /** Finished actions (`share-route`, …) → how many. */
  steps: Record<string, number>;
}

export interface AddAnswer {
  /** Counting is switched off by the owner: the edge pauses. */
  off?: true;
  /** How long an isolate collects before the next delivery. */
  delayMs: number;
  /** This isolate should carry the totals to the server now. */
  pump?: true;
}

export type SaltAnswer = { salt: string } | { off: true; pump?: true };

/** What the edge's minute cron carries to the server; every number is the day's (minute's) total so far, so a repeat is harmless. */
export interface TakeAnswer {
  v: 1;
  at: number;
  enabled: boolean;
  days: { day: string; rows: [country: string, visits: number, people: number][]; steps: Record<string, number> }[];
  /** `[epoch minute, visits]`. */
  minutes: [number, number][];
}

/** The row of all countries together. */
export const ALL = '*';
