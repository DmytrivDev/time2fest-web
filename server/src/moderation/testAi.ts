/**
 * The controllable AI of the `test` class (SPEC-16 W41, [А14], [П-10], AC-55). `createModeration` wraps the Anthropic
 * adapter with it only when `shouldLoadDoors` (class `test` with `T2F_TEST_DOORS=1`); the `chat-ai` door turns its
 * knobs. It is not a second provider: the wrapper keeps the adapter's id, and with `T2F_AI_ANTHROPIC_URL` set every
 * call in mode `ok` goes to that adapter (the loopback HTTP fake of the integration suites). Without the URL the test
 * stack would have no AI at all (the moderation task in `fallback` → 10 s slow mode in every room), so the wrapper
 * answers itself: moderation `{"score":0}` (allow), translation `[<to>] <text>`, no usage (costs nothing).
 *
 * Knobs per task (`moderation`, `translation`): `ok` (answer), `down` (every call an HTTP 503 at once), `slow <ms>`
 * (answer after `ms`, or `timeout` when the caller's signal ends first). One moderation knob: the score of the next
 * `n` answers (or of every answer) — a synthetic score, also when the URL is set. Probes follow the task mode of
 * moderation and never consume a scored answer. The quiet-mode score (`depth`) follows the moderation mode too; without
 * the URL it has no answer, so the page keeps its own list of greetings. The text is never logged or kept.
 */
import { processSingleton } from '../platform/singleton';
import type { AiProvider, ModerationRaw, ProviderAnswer } from './ports';

export type TestAiTask = 'moderation' | 'translation';
export type TestAiMode = 'ok' | 'down' | 'slow';

export interface TestAiTaskState {
  mode: TestAiMode;
  /** Only for `slow`. */
  ms?: number;
}

export interface TestAiState {
  moderation: TestAiTaskState;
  translation: TestAiTaskState;
  /** The forced moderation score and how many answers it still covers (`null` = every answer). */
  score: { value: number; left: number | null } | null;
  /** True when the wrapper answers itself in `ok` (no `T2F_AI_ANTHROPIC_URL`). */
  synthetic: boolean;
}

export interface TestAiControl {
  /** The wrapped provider the provider layer calls. */
  readonly provider: AiProvider;
  setMode(task: TestAiTask, mode: TestAiMode, ms?: number): void;
  /** The score of the next `next` moderation answers (all of them when `next` is absent); `null` clears it. */
  setScore(value: number | null, next?: number): void;
  /** Both tasks `ok`, no forced score. */
  reset(): void;
  state(): TestAiState;
}

const DOWN: ProviderAnswer<never> = { ok: false, kind: 'http', status: 503 };
const TIMEOUT: ProviderAnswer<never> = { ok: false, kind: 'timeout' };

/** Waits `ms`; false when `signal` ends first. */
function wait(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

const scoreAnswer = (value: number): ProviderAnswer<ModerationRaw> => ({ ok: true, value: { raw: JSON.stringify({ score: value }) }, ms: 0 });

/** Wraps `base`; `synthetic` = answer in `ok` without calling `base` (no AI URL in this stack). */
export function createTestAiControl(base: AiProvider, synthetic: boolean): TestAiControl {
  const fresh = (): TestAiState => ({ moderation: { mode: 'ok' }, translation: { mode: 'ok' }, score: null, synthetic });
  let state = fresh();

  /** `undefined` = go on and answer; otherwise the failure to return. */
  async function gate(task: TestAiTask, signal: AbortSignal): Promise<ProviderAnswer<never> | undefined> {
    const s = state[task];
    if (s.mode === 'down') return DOWN;
    if (s.mode === 'slow' && !(await wait(s.ms ?? 0, signal))) return TIMEOUT;
    // The knob may have moved to `down` while this call waited.
    return state[task].mode === 'down' ? DOWN : undefined;
  }

  function takeScore(): number | undefined {
    const forced = state.score;
    if (forced === null) return undefined;
    if (forced.left !== null) {
      forced.left -= 1;
      if (forced.left <= 0) state.score = null;
    }
    return forced.value;
  }

  const provider = {
    id: base.id,
    get configured() {
      return synthetic || base.configured;
    },
    async moderate(text: string, lang: string | undefined, signal: AbortSignal): Promise<ProviderAnswer<ModerationRaw>> {
      const failed = await gate('moderation', signal);
      if (failed !== undefined) return failed;
      const forced = takeScore();
      if (forced !== undefined) return scoreAnswer(forced);
      return synthetic ? scoreAnswer(0) : base.moderate(text, lang, signal);
    },
    async depth(text: string, signal: AbortSignal): Promise<ProviderAnswer<ModerationRaw>> {
      const failed = await gate('moderation', signal);
      if (failed !== undefined) return failed;
      return synthetic ? { ok: false, kind: 'not-configured' } : base.depth(text, signal);
    },
    async translate(
      input: Parameters<AiProvider['translate']>[0],
      signal: AbortSignal,
      options?: Parameters<AiProvider['translate']>[2],
    ): Promise<ProviderAnswer<{ text: string }>> {
      const failed = await gate('translation', signal);
      if (failed !== undefined) return failed;
      return synthetic ? { ok: true, value: { text: `[${input.to}] ${input.text}` }, ms: 0 } : base.translate(input, signal, options);
    },
    async probe(signal: AbortSignal): Promise<ProviderAnswer<ModerationRaw>> {
      const failed = await gate('moderation', signal);
      if (failed !== undefined) return failed;
      return synthetic ? scoreAnswer(0) : base.probe(signal);
    },
  } satisfies AiProvider;

  return {
    provider,
    setMode(task, mode, ms) {
      state[task] = mode === 'slow' ? { mode, ms: ms ?? 0 } : { mode };
    },
    setScore(value, next) {
      state.score = value === null ? null : { value, left: next ?? null };
    },
    reset() {
      state = fresh();
    },
    state: () => ({ ...state, moderation: { ...state.moderation }, translation: { ...state.translation }, score: state.score && { ...state.score } }),
  };
}

/** Control of a provider layer, keyed by the layer object (one per `createModeration`; shared across bundle copies). */
const controls = processSingleton('t2f.testAiControls', () => new WeakMap<object, TestAiControl>());

export function registerTestAi(layer: object, control: TestAiControl): void {
  controls.set(layer, control);
}

/** The control wired into `layer`, or `undefined` (not the test class with doors). */
export function testAiOf(layer: object): TestAiControl | undefined {
  return controls.get(layer);
}
