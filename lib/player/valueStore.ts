'use client';

/**
 * Значення провайдера — сховищем у контексті, а не самим значенням (2026-12-23).
 *
 * Нове значення контексту React доносить і в ще не гідратовані межі `Suspense` нижче (сторінка чи блок, чий шматок JS ще
 * в дорозі) і, якщо оновлення термінове, викидає їхній серверний HTML: на повільній мережі сторінка мінялась скелетоном
 * і «стрибала» (CLS). Сховище в контексті — той самий об'єкт увесь час; читачі підписуються самі
 * (`useSyncExternalStore`): гідратовані оновлюються одразу й терміново, ще не гідратовані — коли гідратуються.
 */
import { useLayoutEffect, useState, useSyncExternalStore } from 'react';

export interface ValueStore<T> {
  readonly kind: 'value-store';
  get(): T;
  /** Значення першого рендеру (як у статичному HTML) — знімок для гідратації читачів. */
  getInitial(): T;
  set(next: T): void;
  subscribe(listener: () => void): () => void;
}

export function createValueStore<T>(initial: T): ValueStore<T> {
  let cur = initial;
  const listeners = new Set<() => void>();
  return {
    kind: 'value-store',
    get: () => cur,
    getInitial: () => initial,
    set(next) {
      if (Object.is(next, cur)) return;
      cur = next;
      listeners.forEach((l) => l());
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

export const isValueStore = (v: unknown): v is ValueStore<unknown> =>
  typeof v === 'object' && v !== null && (v as Partial<ValueStore<unknown>>).kind === 'value-store';

/** Сховище на весь час життя провайдера; нове значення — після коміту, до відмальовки. */
export function useValueStore<T>(value: T): ValueStore<T> {
  const [store] = useState(() => createValueStore(value));
  useLayoutEffect(() => store.set(value), [store, value]);
  return store;
}

const noSubscribe = () => () => undefined;
const noValue = () => null;

/** Значення зі сховища (підписка) або, якщо в контексті просте значення (історії, тести), — воно саме. */
export function useStoreValue<T>(ctx: ValueStore<T> | T | null): T | null {
  const store = isValueStore(ctx) ? (ctx as ValueStore<T>) : null;
  const fromStore = useSyncExternalStore(store ? store.subscribe : noSubscribe, store ? store.get : noValue, store ? store.getInitial : noValue);
  return store ? fromStore : (ctx as T | null);
}
