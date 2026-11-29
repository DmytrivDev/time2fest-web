/**
 * Process-wide singletons (SPEC-16 P4b). A Next build loads a module once per bundle — the instrumentation chunk that
 * starts the background tickers and the route chunks that serve the API — so module-level state (a cache, a dirty
 * set, a fault switch) would split into two copies inside one process: the route writes one, the ticker reads the
 * other. Module-level state shared by routes and tickers is created through `processSingleton`, which keeps one value
 * per key on `globalThis` for every module copy.
 */
const KEY = Symbol.for('t2f.processSingletons');

export function processSingleton<T>(key: string, factory: () => T): T {
  const g = globalThis as unknown as Record<symbol, Map<string, unknown> | undefined>;
  const all = (g[KEY] ??= new Map());
  if (!all.has(key)) all.set(key, factory());
  return all.get(key) as T;
}
