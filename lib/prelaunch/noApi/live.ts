/* eslint-disable @typescript-eslint/no-unused-vars -- заглушки повторюють підписи справжніх хуків (виклики передають аргументи). */
/**
 * Передстартова збірка: трансляцій до 31 грудня немає. Модуль стоїть на місці `@/lib/api/hooks/live` (`resolveAlias`
 * у `next.config.ts`) для частин режиму вечірки (пакет 3): каталог мовою сторінки без ланцюжків джерел і без мережі
 * (сервіс ефіру й realtime у пакет не йдуть). Які трансляції очікуються — `content/prelaunch/expected-streams.json`.
 */
import { useMemo } from 'react';
import { getData } from '@/lib/data/load';
import type { Dataset, StreamChain } from '@/lib/data/types';

type Chains = ReadonlyMap<string, StreamChain>;
const NO_CHAINS: Chains = new Map();

export function useStreamChains(): Chains {
  return NO_CHAINS;
}

export function useStreamChainsSettled(): boolean {
  return true;
}

export function useStreamChain(_eventId: string | null | undefined): StreamChain | undefined {
  return undefined;
}

export function getStreamChains(): Chains {
  return NO_CHAINS;
}

export function withChains(data: Dataset, chains: Chains): Dataset {
  return chains === data.chainsByEventId ? data : { ...data, chainsByEventId: chains };
}

export function useLiveData(): Dataset {
  const data = getData();
  return useMemo(() => withChains(data, NO_CHAINS), [data]);
}

export function useViewers(): readonly never[] {
  return [];
}

export function usePeopleNow(): number | undefined {
  return undefined;
}

export function useOwnerOnline(): number | undefined {
  return undefined;
}
