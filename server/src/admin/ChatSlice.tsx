'use client';
/** «Чат» slice (SPEC-15 W29, AC-35, AC-36): polls the announcements every 5 s (not while the tab is hidden); publishes and removes through `/cms-api/chat/announcements*`. */
import { useCallback, useEffect, useState } from 'react';
import { callApi } from './api';
import { ChatView, type AnnouncementRow, type ChatSettingsValues, type QueueAction, type QueueRow } from './ChatView';
import { CHAT_TEXT } from './messages';

const POLL_MS = 5000;

export function ChatSlice() {
  const [rows, setRows] = useState<AnnouncementRow[] | null>(null);
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [settings, setSettings] = useState<ChatSettingsValues | null>(null);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    const res = await callApi('GET', '/chat/announcements').catch(() => null);
    const answer = res?.body as { ok?: boolean; value?: { announcements: AnnouncementRow[] } } | null | undefined;
    if (res && res.status === 200 && answer?.ok && answer.value) {
      setRows(answer.value.announcements);
      setFailed(false);
    } else setFailed(true);
    const q = await callApi('GET', '/chat/queue').catch(() => null);
    const qa = q?.body as { ok?: boolean; value?: { items: QueueRow[] } } | null | undefined;
    if (q && q.status === 200 && qa?.ok && qa.value) setQueue(qa.value.items);
  }, []);

  const loadSettings = useCallback(async () => {
    const res = await callApi('GET', '/chat/settings').catch(() => null);
    const answer = res?.body as { ok?: boolean; value?: { settings: ChatSettingsValues } } | null | undefined;
    if (res && res.status === 200 && answer?.ok && answer.value) setSettings(answer.value.settings);
  }, []);

  useEffect(() => {
    void load();
    void loadSettings();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [load, loadSettings]);

  async function send(path: string, body: unknown, done: string) {
    const res = await callApi('POST', path, body).catch(() => null);
    const ok = !!res && res.status >= 200 && res.status < 300 && (res.body as { ok?: boolean } | null)?.ok === true;
    setMessage(ok ? done : res?.status === 400 ? CHAT_TEXT.invalid : res?.status === 404 ? CHAT_TEXT.notFound : CHAT_TEXT.failed);
    if (ok) await load();
  }

  async function queueAction(messageId: string, action: QueueAction) {
    const res = await callApi('POST', '/chat/queue/action', { messageId, action }).catch(() => null);
    const answer = res?.body as { ok?: boolean; value?: { changed: boolean } } | null | undefined;
    if (res && res.status >= 200 && res.status < 300 && answer?.ok === true) {
      setMessage(answer.value?.changed === false ? CHAT_TEXT.actionNoop : (CHAT_TEXT.actionDone[action] ?? ''));
      await load();
    } else setMessage(res?.status === 404 ? CHAT_TEXT.notFound : CHAT_TEXT.failed);
  }

  async function saveSettings(values: ChatSettingsValues) {
    const res = await callApi('POST', '/chat/settings', values).catch(() => null);
    const answer = res?.body as { ok?: boolean } | null | undefined;
    if (res && res.status >= 200 && res.status < 300 && answer?.ok === true) {
      setMessage(CHAT_TEXT.settingsDone);
      await loadSettings();
    } else setMessage(res?.status === 400 ? CHAT_TEXT.settingsInvalid : CHAT_TEXT.failed);
  }

  if (!rows) return <p data-testid="chat-slice-state">{failed ? CHAT_TEXT.unavailable : CHAT_TEXT.loading}</p>;
  return (
    <ChatView
      announcements={rows}
      queue={queue}
      settings={settings}
      onQueueAction={(id, action) => void queueAction(id, action)}
      onSlow={(room, seconds) => void send('/chat/slow', { room, seconds }, CHAT_TEXT.slowDone)}
      onSaveSettings={(values) => void saveSettings(values)}
      message={message || (failed ? CHAT_TEXT.unavailable : '')}
      onPublish={(text) => void send('/chat/announcements', { text }, CHAT_TEXT.published)}
      onRemove={(id) => void send('/chat/announcements/remove', { id }, CHAT_TEXT.removedDone)}
    />
  );
}
