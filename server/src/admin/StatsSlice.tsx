'use client';
/** «Статистика» slice: reads the ready snapshot once a minute (not while the tab is hidden) and holds the switch. */
import { useCallback, useEffect, useState } from 'react';
import type { StatsAnswer } from '../stats/schema';
import { callApi } from './api';
import { StatsView } from './StatsView';
import { STATS_TEXT } from './statsText';

const POLL_MS = 60_000;

export function StatsSlice() {
  const [state, setState] = useState<{ answer: StatsAnswer; readAt: number } | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const res = await callApi('GET', '/stats').catch(() => null);
    const body = res?.body as { ok?: boolean; value?: StatsAnswer } | null | undefined;
    if (res?.status === 200 && body?.ok && body.value) {
      setState({ answer: body.value, readAt: Date.now() });
      setFailed(false);
    } else setFailed(true);
  }, []);

  useEffect(() => {
    void load();
    const whenSeen = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const timer = setInterval(whenSeen, POLL_MS);
    document.addEventListener('visibilitychange', whenSeen);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', whenSeen);
    };
  }, [load]);

  async function toggle(enabled: boolean) {
    const res = await callApi('POST', '/stats/toggle', { enabled }).catch(() => null);
    if (res?.status === 200) await load();
    else setFailed(true);
  }

  if (!state) return <p data-testid="stats-slice-state">{failed ? STATS_TEXT.unavailable : STATS_TEXT.loading}</p>;
  const { snapshot, enabled } = state.answer;
  if (!snapshot) return <p data-testid="stats-slice-state">{enabled ? STATS_TEXT.noSnapshot : STATS_TEXT.off}</p>;
  return <StatsView snapshot={snapshot} enabled={enabled} now={state.readAt} message={failed ? STATS_TEXT.unavailable : undefined} onToggle={(v) => void toggle(v)} />;
}
