/**
 * Хто увійшов — для хедера й меню. На сервері й під час гідратації — гість (розмітка статичного експорту однакова),
 * далі — зі сховища акаунта. Ім'я — нік з чату, інакше частина email до «@».
 */
import { useSyncExternalStore } from 'react';
import type { HeaderUser } from '@/components/shell/Header';
import { OWNER_FACE } from '@/lib/live/ownerFace';
import { useIsOwner, useProfile, useSession } from '@/lib/api/hooks/auth';
import { useIsStreamer, useStreamerPicture } from '@/lib/api/hooks/streamers';

const noopSubscribe = () => () => undefined;

export function useHydrated(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

/**
 * Пас того, хто увійшов, — «Пас ✓» у хедері (після гідратації, як і користувач). Джерело — сесія (сервіс входу); чинний пас
 * для стрімера теж пас: кнопки «Новорічний пас» у шапці немає (власник 2026-12-23).
 */
export function useHeaderPass(): boolean {
  const hydrated = useHydrated();
  const hasPass = useSession().session?.hasPass ?? false;
  const streamer = useIsStreamer();
  return hydrated && (hasPass || streamer);
}

export function useHeaderUser(): HeaderUser | null {
  const hydrated = useHydrated();
  const email = useSession().session?.user?.email ?? null;
  const profile = useProfile();
  const nick = profile?.nick;
  // Прапор аватара — обраний у чаті/при реєстрації, інакше визначений за країною.
  const flag = profile?.flagCode ?? profile?.detectedFlag ?? undefined;
  const streamerPicture = useStreamerPicture();
  const picture = useIsOwner() ? OWNER_FACE : streamerPicture;
  if (!hydrated || !email) return null;
  return { name: nick?.trim() || email.split('@')[0] || email, flag, picture };
}
