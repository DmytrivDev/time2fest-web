/** «Чат» view (SPEC-15 W29, AC-35, AC-36): a text box «Опублікувати» (≤500 characters) and the recent announcements with «Прибрати». */
import { kyivTime } from './format';
import { useState } from 'react';
import { CHAT_TEXT } from './messages';

export interface AnnouncementRow {
  id: string;
  text: string;
  createdAt: number;
  deletedAt: number | null;
}

/** The owner's view of one queue item (AC-31): never the reporters' or the author's ids. */
export interface QueueRow {
  messageId: string;
  room: string;
  text: string | null;
  nick: string | null;
  flagCode: string | null;
  kind: string;
  reporters: number;
  firstAt: number;
  lastAt: number;
  state: string;
}

export type QueueAction = 'restore' | 'hide' | 'dismiss';

export interface ChatSettingsValues {
  newAuthorMessages: number;
  holdNewAuthorsRooms: readonly string[];
  reviewHoldMinutes: number;
  fallbackSlowSeconds: number;
  spikePerMinute: number;
  spikeSlowSeconds: number;
  reportLimit: number;
  reportWindowMinutes: number;
  nightReportHide: number;
  unattendedWorldSlowSeconds: number;
  commentPassPercent: number;
  quietPassPercent: number;
}

const MAX = 500;
const NUMERIC_KEYS = Object.keys(CHAT_TEXT.settingsFields) as (keyof ChatSettingsValues & string)[];

export interface ChatViewProps {
  announcements: AnnouncementRow[];
  queue: QueueRow[];
  settings: ChatSettingsValues | null;
  message: string;
  onPublish(text: string): void;
  onRemove(id: string): void;
  onQueueAction(messageId: string, action: QueueAction): void;
  onSlow(room: string, seconds: number): void;
  onSaveSettings(values: ChatSettingsValues): void;
}

function QueueTable(props: { queue: QueueRow[]; onAction(messageId: string, action: QueueAction): void }) {
  if (props.queue.length === 0) return <p data-testid="chat-queue-empty">{CHAT_TEXT.queueEmpty}</p>;
  return (
    <table data-testid="chat-queue">
      <thead>
        <tr>
          {Object.values(CHAT_TEXT.queueColumns).map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {props.queue.map((q) => (
          <tr key={q.messageId} data-testid="chat-queue-row">
            <td className="t2f-nowrap">{kyivTime(q.firstAt)}</td>
            <td>{q.room}</td>
            <td>{q.nick === null ? CHAT_TEXT.erased : `${q.flagCode ? `${q.flagCode} ` : ''}${q.nick}`}</td>
            <td style={{ whiteSpace: 'pre-wrap' }}>{q.text ?? CHAT_TEXT.erased}</td>
            <td>{CHAT_TEXT.kinds[q.kind] ?? q.kind}</td>
            <td>{q.reporters}</td>
            <td>{CHAT_TEXT.states[q.state] ?? q.state}</td>
            <td>
              {(['restore', 'hide', 'dismiss'] as const).map((a) => (
                <button key={a} type="button" onClick={() => props.onAction(q.messageId, a)}>
                  {CHAT_TEXT.actions[a]}
                </button>
              ))}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SlowForm(props: { onSlow(room: string, seconds: number): void }) {
  const [room, setRoom] = useState('world');
  const [seconds, setSeconds] = useState('0');
  return (
    <form
      data-testid="chat-slow-form"
      onSubmit={(e) => {
        e.preventDefault();
        props.onSlow(room.trim(), Number(seconds));
      }}
    >
      <label style={{ display: 'block' }}>
        {CHAT_TEXT.slowRoom}
        <input name="room" value={room} onChange={(e) => setRoom(e.target.value)} />
      </label>
      <label style={{ display: 'block' }}>
        {CHAT_TEXT.slowSeconds}
        <input name="seconds" type="number" min={0} max={300} step={1} value={seconds} onChange={(e) => setSeconds(e.target.value)} />
      </label>
      <button type="submit">{CHAT_TEXT.slowApply}</button>
    </form>
  );
}

function SettingsForm(props: { settings: ChatSettingsValues; onSave(values: ChatSettingsValues): void }) {
  const [form, setForm] = useState<Record<string, string>>(() => {
    const f: Record<string, string> = { holdNewAuthorsRooms: props.settings.holdNewAuthorsRooms.join(', ') };
    for (const k of NUMERIC_KEYS) f[k] = String(props.settings[k]);
    return f;
  });
  return (
    <form
      data-testid="chat-settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        const next: Record<string, unknown> = {};
        for (const k of NUMERIC_KEYS) next[k] = Number(form[k]);
        next.holdNewAuthorsRooms = (form.holdNewAuthorsRooms ?? '')
          .split(',')
          .map((r) => r.trim())
          .filter((r) => r !== '');
        props.onSave(next as unknown as ChatSettingsValues);
      }}
    >
      <label style={{ display: 'block' }}>
        {CHAT_TEXT.settingsRooms}
        <input name="holdNewAuthorsRooms" value={form.holdNewAuthorsRooms} onChange={(e) => setForm((f) => ({ ...f, holdNewAuthorsRooms: e.target.value }))} />
      </label>
      {NUMERIC_KEYS.map((k) => (
        <label key={k} style={{ display: 'block' }}>
          {CHAT_TEXT.settingsFields[k]}
          <input name={k} type="number" step={1} value={form[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} />
        </label>
      ))}
      <button type="submit">{CHAT_TEXT.settingsSave}</button>
    </form>
  );
}

export function ChatView(props: ChatViewProps) {
  const [text, setText] = useState('');
  return (
    <div data-testid="chat-slice">
      {props.message ? <p role="status">{props.message}</p> : null}
      <h3>{CHAT_TEXT.queueTitle}</h3>
      <p>{CHAT_TEXT.queueIntro}</p>
      <QueueTable queue={props.queue} onAction={props.onQueueAction} />
      <h3>{CHAT_TEXT.slowTitle}</h3>
      <SlowForm onSlow={props.onSlow} />
      {props.settings ? (
        <>
          <h3>{CHAT_TEXT.settingsTitle}</h3>
          <SettingsForm settings={props.settings} onSave={props.onSaveSettings} />
        </>
      ) : null}
      <p>{CHAT_TEXT.intro}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim() === '') return;
          props.onPublish(text);
          setText('');
        }}
      >
        <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={MAX} rows={3} aria-label={CHAT_TEXT.textLabel} />
        <span>{CHAT_TEXT.counter(text.length)}</span>
        <button type="submit" disabled={text.trim() === ''}>
          {CHAT_TEXT.publish}
        </button>
      </form>
      {props.announcements.length === 0 ? (
        <p>{CHAT_TEXT.empty}</p>
      ) : (
        <table>
          <tbody>
            {props.announcements.map((a) => (
              <tr key={a.id}>
                <td className="t2f-nowrap">{kyivTime(a.createdAt)}</td>
                <td style={{ whiteSpace: 'pre-wrap' }}>{a.text}</td>
                <td>
                  {a.deletedAt !== null ? (
                    CHAT_TEXT.removed
                  ) : (
                    <button type="button" onClick={() => props.onRemove(a.id)}>
                      {CHAT_TEXT.remove}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
