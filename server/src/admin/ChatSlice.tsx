'use client';
/** «Чат» slice (SPEC-15 W29, AC-35, AC-36): polls the announcements every 5 s (not while the tab is hidden); publishes and removes through `/cms-api/chat/announcements*`. */
import { useCallback, useEffect, useState } from 'react';
import { callApi } from './api';
import { ChatView, type AnnouncementRow } from './ChatView';
import { CHAT_TEXT } from './messages';

const POLL_MS = 5000;

export function ChatSlice() {
  const [rows, setRows] = useState<AnnouncementRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    const res = await callApi('GET', '/chat/announcements').catch(() => null);
    const answer = res?.body as { ok?: boolean; value?: { announcements: AnnouncementRow[] } } | null | undefined;
    if (res && res.status === 200 && answer?.ok && answer.value) {
      setRows(answer.value.announcements);
      setFailed(false);
    } else setFailed(true);
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  async function send(path: string, body: unknown, done: string) {
    const res = await callApi('POST', path, body).catch(() => null);
    const ok = !!res && res.status >= 200 && res.status < 300 && (res.body as { ok?: boolean } | null)?.ok === true;
    setMessage(ok ? done : res?.status === 400 ? CHAT_TEXT.invalid : res?.status === 404 ? CHAT_TEXT.notFound : CHAT_TEXT.failed);
    if (ok) await load();
  }

  if (!rows) return <p data-testid="chat-slice-state">{failed ? CHAT_TEXT.unavailable : CHAT_TEXT.loading}</p>;
  return (
    <ChatView
      announcements={rows}
      message={message || (failed ? CHAT_TEXT.unavailable : '')}
      onPublish={(text) => void send('/chat/announcements', { text }, CHAT_TEXT.published)}
      onRemove={(id) => void send('/chat/announcements/remove', { id }, CHAT_TEXT.removedDone)}
    />
  );
}
