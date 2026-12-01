'use client';
/**
 * Festival-state view (AC-75, AC-76, AC-78): polls the owner read path every 3 s (stops while the tab is hidden),
 * a block named in `errors` shows "недоступно" instead of data; clock controls only when `controls` is set.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { FestivalStateBlock, FestivalStateView as View } from '@time2fest/contracts';
import { callApi } from './api';
import { kyivAt, kyivTime } from './format';
import { FESTIVAL_TEXT as F, momentKindText, phaseText, reasonOf, reasonText, zoneText } from './messages';

const POLL_MS = 3000;
const MOMENTS_SHOWN = 5;
const sec = (ms: number | null) => (ms === null ? '—' : `${Math.round(ms / 1000)} с`);

type Confirm = { label: string; body: Record<string, unknown> } | null;

function Block({ id, bad, title, children }: { id: FestivalStateBlock; bad: boolean; title: string; children: ReactNode }) {
  return (
    <section data-testid={`festival-${id}`}>
      <h3>{title}</h3>
      {bad ? <p data-testid={`festival-${id}-error`}>недоступно</p> : children}
    </section>
  );
}

/** One metric card: a small title and a big value (block `id` keeps the old test ids). */
function Metric({ id, bad, title, value, note }: { id: FestivalStateBlock; bad: boolean; title: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="t2f-metric" data-testid={`festival-${id}`}>
      <span className="t2f-metric__title">{title}</span>
      {bad ? (
        <span className="t2f-metric__value" data-testid={`festival-${id}-error`}>
          недоступно
        </span>
      ) : (
        <>
          <span className="t2f-metric__value">{value}</span>
          {note ? <span className="t2f-metric__note">{note}</span> : null}
        </>
      )}
    </div>
  );
}

type Moment = { at: number; kind: string; subject?: string | null };

function MomentRows({ rows }: { rows: readonly Moment[] }) {
  return (
    <>
      {rows.map((m) => (
        <tr key={`${m.at}-${m.kind}-${m.subject ?? ''}`} data-testid="festival-moment">
          <td className="t2f-nowrap">{kyivTime(m.at)}</td>
          <td>
            {momentKindText(m.kind)} <span className="t2f-code">{m.kind}</span>
          </td>
          <td>{m.subject ? zoneText(m.subject) : '—'}</td>
        </tr>
      ))}
    </>
  );
}

function MomentsTable({ moments }: { moments: readonly Moment[] }) {
  const head = (
    <thead>
      <tr>
        <th>{F.time}</th>
        <th>{F.what}</th>
        <th>{F.where}</th>
      </tr>
    </thead>
  );
  const rest = moments.slice(MOMENTS_SHOWN);
  return (
    <>
      <table className="t2f-table">
        {head}
        <tbody>
          <MomentRows rows={moments.slice(0, MOMENTS_SHOWN)} />
        </tbody>
      </table>
      {rest.length > 0 ? (
        <details className="t2f-more">
          <summary>{`${F.showMore} (${rest.length})`}</summary>
          <table className="t2f-table">
            {head}
            <tbody>
              <MomentRows rows={rest} />
            </tbody>
          </table>
        </details>
      ) : null}
    </>
  );
}

export function FestivalStateView({ controls }: { controls: boolean }) {
  const [view, setView] = useState<View | null>(null);
  const [updatedAt, setUpdatedAt] = useState('');
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState('');
  const [momentText, setMomentText] = useState('');
  const [confirm, setConfirm] = useState<Confirm>(null);

  const load = useCallback(async () => {
    const res = await callApi('GET', '/festival-state');
    // The endpoint answers `{ ok, value }`; a bare view is accepted too.
    const body = res.body as (View & { value?: undefined }) | { ok?: boolean; value?: View } | null;
    const value = body && 'value' in body && body.value ? body.value : (body as View | null);
    if (res.status === 200 && value && Array.isArray(value.moments)) {
      setView(value);
      setUpdatedAt(String(Date.now()));
      setFailed(false);
    } else {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      if (timer !== undefined) return;
      void load();
      timer = setInterval(() => void load(), POLL_MS);
    };
    const stop = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [load]);

  async function run() {
    if (!confirm) return;
    const res = await callApi('POST', '/clock', confirm.body);
    const ok = res.status >= 200 && res.status < 300 && (res.body as { ok?: unknown } | null)?.ok !== false;
    setMessage(ok ? '' : reasonText(reasonOf(res.body)));
    setConfirm(null);
    if (ok) await load();
  }

  function askSet() {
    const ms = Date.parse(momentText);
    if (Number.isNaN(ms)) {
      setMessage('Вкажіть момент у форматі дати й часу (ISO).');
      return;
    }
    setMessage('');
    setConfirm({ label: `Виставити момент ${momentText} (швидкість 1)?`, body: { action: 'set', at: ms } });
  }

  if (!view) {
    return <div data-testid="festival-slice">{failed ? 'Стан свята недоступний.' : 'Завантаження…'}</div>;
  }

  const bad = (b: FestivalStateBlock) => view.errors?.includes(b) === true;
  const nextMoment = view.moments[0];

  return (
    <div data-testid="festival-slice" data-updated-at={updatedAt}>
      {failed ? <p role="alert">Оновлення не вдалося, показано попередній стан.</p> : null}
      <div className="t2f-metrics">
        <Metric id="phase" bad={bad('phase')} title={F.phase} value={phaseText(view.phase)} />
        <Metric
          id="slot"
          bad={bad('slot')}
          title={F.slots}
          value={view.slot.current ? zoneText(view.slot.current) : '—'}
          note={`${F.nextSlot}: ${view.slot.next ? zoneText(view.slot.next) : '—'}`}
        />
        <Metric
          id="clock"
          bad={bad('clock')}
          title={F.clock}
          value={<span data-testid="festival-clock-text">{view.clock.virtual ? `${F.clockVirtual} ×${view.clock.speed}` : F.clockReal}</span>}
          note={`${view.clock.now !== undefined ? `${F.now} ${kyivAt(view.clock.now)} · ` : ''}${F.epoch} ${view.clock.epoch}`}
        />
        <Metric
          id="scheduler"
          bad={bad('scheduler')}
          title={`${F.scheduler}: ${F.missed.toLowerCase()}`}
          value={view.scheduler.missed24h}
          note={`${F.renewed} ${sec(view.scheduler.renewedAgeMs)} ${F.ago} · ${F.delay} ${sec(view.scheduler.delayMs)} · ${F.epoch} ${view.scheduler.epoch}`}
        />
        <Metric id="edge" bad={bad('edge')} title={F.edge} value={view.edgeSkewMs === null ? '—' : `${view.edgeSkewMs} мс`} />
      </div>
      <Block id="moments" bad={bad('moments')} title={F.moments}>
        {view.moments.length === 0 ? (
          <p>{F.noMoments}</p>
        ) : (
          <>
            <p data-testid="festival-next-moment" data-at={nextMoment?.at}>
              {`${F.nextMoment}: `}
              <strong>{nextMoment ? `${momentKindText(nextMoment.kind)} — ${kyivAt(nextMoment.at)}` : '—'}</strong>
            </p>
            <MomentsTable moments={view.moments} />
          </>
        )}
      </Block>

      {controls ? (
        <div data-testid="festival-controls">
          <p>
            <label>
              Момент{' '}
              <input value={momentText} placeholder="2027-01-01T00:00:00Z" onChange={(e) => setMomentText(e.target.value)} data-testid="clock-moment" />
            </label>{' '}
            <button type="button" onClick={askSet} data-testid="clock-set">
              Виставити момент
            </button>{' '}
            <button type="button" onClick={() => setConfirm({ label: 'Повернути справжній час?', body: { action: 'real' } })} data-testid="clock-real">
              Повернути справжній час
            </button>{' '}
            <button type="button" onClick={() => setConfirm({ label: 'Почати ніч знову?', body: { action: 'restart-night' } })} data-testid="clock-restart">
              Почати ніч знову
            </button>
          </p>
          {confirm ? (
            <p data-testid="clock-confirm">
              {`${confirm.label} `}
              <button type="button" onClick={run} data-testid="clock-confirm-yes">
                Так
              </button>{' '}
              <button type="button" onClick={() => setConfirm(null)} data-testid="clock-confirm-no">
                Скасувати
              </button>
            </p>
          ) : null}
        </div>
      ) : null}
      {message ? (
        <p role="alert" data-testid="festival-error">
          {message}
        </p>
      ) : null}
    </div>
  );
}
