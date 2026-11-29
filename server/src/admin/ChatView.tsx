/** «Чат» view (SPEC-15 W29, AC-35, AC-36): a text box «Опублікувати» (≤500 characters) and the recent announcements with «Прибрати». */
import { useState } from 'react';
import { CHAT_TEXT } from './messages';

export interface AnnouncementRow {
  id: string;
  text: string;
  createdAt: number;
  deletedAt: number | null;
}

const MAX = 500;

export function ChatView(props: { announcements: AnnouncementRow[]; message: string; onPublish(text: string): void; onRemove(id: string): void }) {
  const [text, setText] = useState('');
  return (
    <div data-testid="chat-slice">
      <p>{CHAT_TEXT.intro}</p>
      {props.message ? <p role="status">{props.message}</p> : null}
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
                <td>{new Date(a.createdAt).toISOString()}</td>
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
