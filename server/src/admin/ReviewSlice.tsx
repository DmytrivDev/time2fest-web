'use client';
/**
 * «Чекають твого рішення» (SPEC-21b): the owner's one-tap queue, made for the phone. Reads `GET /cms-api/streams/queue`
 * every 10 s (not while hidden). A tap is sent at once, without a question or a reason; its card shows the result with a
 * way back. `?video=<id>` (the link of a Telegram message) scrolls to that card.
 */
import type { ReviewCard, ReviewChoice, ReviewQueueValue, StreamsDecider } from '@time2fest/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { callApi } from './api';
import { REVIEW_TEXT as T, reviewReasonText } from './messages';

const POLL_MS = 10_000;
const DECIDERS: StreamsDecider[] = ['self', 'night'];

const span = (ms: number): string => {
  const m = Math.max(0, Math.round(ms / 60_000));
  return m < 60 ? `${m} хв` : `${Math.floor(m / 60)} год${m % 60 ? ` ${m % 60} хв` : ''}`;
};
const flag = (iso: string) => (/^[A-Z]{2}$/.test(iso) ? String.fromCodePoint(...[...iso].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : '');

function Card({ card, now, busy, error, marked, onTap }: { card: ReviewCard; now: number; busy: boolean; error?: string; marked: boolean; onTap: (choice: ReviewChoice) => void }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (marked) ref.current?.scrollIntoView({ block: 'center' });
  }, [marked]);
  const left = Date.parse(card.midnight) - now;
  const waiting = card.state === 'proposed';
  const onSite = card.state === 'approved' || card.state === 'active';
  const air = card.startedAt ? T.onAirFor(span(now - Date.parse(card.startedAt))) : card.live ? T.live : T.notLive;
  const o = card.opinion;
  return (
    <article ref={ref} className={`t2f-review__card${marked ? ' is-marked' : ''}`} data-testid={`review-${card.videoId}`} data-state={card.state}>
      {card.facebookUrl ? null : (
        <a className="t2f-review__pic" href={`https://www.youtube.com/watch?v=${card.videoId}`} target="_blank" rel="noreferrer">
          <img src={`https://i.ytimg.com/vi/${card.videoId}/hqdefault${card.live ? '_live' : ''}.jpg`} alt="" loading="lazy" referrerPolicy="no-referrer" />
        </a>
      )}
      <div className="t2f-review__body">
        <p className="t2f-review__place">
          {flag(card.countryIso)} {card.place}
        </p>
        <p className="t2f-review__time">{left > 0 ? T.toMidnight(span(left)) : T.afterMidnight(span(-left))}</p>
        <p className="t2f-review__title">{card.title ?? T.noTitle}</p>
        <p className="t2f-review__meta">{[card.channel, card.facebookUrl ? '' : air, card.viewers ? T.viewers(card.viewers) : ''].filter(Boolean).join(' · ')}</p>
        {card.facebookUrl ? (
          <p>
            {T.facebook}{' '}
            <a href={card.facebookUrl} target="_blank" rel="noreferrer">
              {T.openFacebook}
            </a>
          </p>
        ) : null}
        {waiting && card.clockGuess ? <p className="t2f-review__opinion">{T.clockGuess}</p> : null}
        {o ? (
          <p className="t2f-review__opinion" data-verdict={o.verdict}>
            {`Claude: ${[`${T.verdict[o.verdict]}, ${Math.round(o.confidence * 100)} %`, o.shows, T.picture[o.picture]].filter(Boolean).join(' - ')}`}
          </p>
        ) : null}
        {waiting ? null : <p className="t2f-review__result">{card.doubt ? T.doubt : (card.byJudge ? T.byJudge : T.state)[card.state]}</p>}
        {card.replaced ? <p>{T.replaced(card.replaced)}</p> : null}
        {error ? <p role="alert">{error}</p> : null}
        <div className="t2f-review__acts">
          {card.doubt ? (
            <>
              <button type="button" className="t2f-btn--primary" disabled={busy} onClick={() => onTap('no')}>
                {T.takeOff}
              </button>
              <button type="button" disabled={busy} onClick={() => onTap('yes')}>
                {T.leave}
              </button>
            </>
          ) : waiting ? (
            <>
              <button type="button" className="t2f-btn--primary" disabled={busy} onClick={() => onTap('yes')}>
                {T.yes}
              </button>
              <button type="button" disabled={busy} onClick={() => onTap('no')}>
                {T.no}
              </button>
            </>
          ) : (
            <button type="button" disabled={busy} onClick={() => onTap(!onSite && card.byJudge ? 'yes' : 'undo')}>
              {!onSite && card.byJudge ? T.anyway : T.undo}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

export function ReviewSlice() {
  const [view, setView] = useState<ReviewQueueValue | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [wanted, setWanted] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await callApi('GET', '/streams/queue').catch(() => null);
    const answer = res?.body as { ok?: boolean; value?: ReviewQueueValue } | null | undefined;
    if (res?.status === 200 && answer?.ok && answer.value) {
      setView(answer.value);
      setFailed(false);
    } else setFailed(true);
  }, []);

  useEffect(() => {
    setWanted(new URLSearchParams(window.location.search).get('video'));
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  async function tap(card: ReviewCard, choice: ReviewChoice) {
    const id = card.videoId;
    setBusy((b) => new Set(b).add(id));
    const res = await callApi('POST', '/streams/decide', { videoId: id, eventId: card.eventId, choice }).catch(() => null);
    const answer = res?.body as { ok?: boolean; error?: { reason?: unknown } } | null | undefined;
    const ok = res?.status === 200 && answer?.ok === true;
    setErrors((e) => ({ ...e, [id]: ok ? '' : reviewReasonText(answer?.error?.reason) }));
    await load();
    setBusy((b) => new Set([...b].filter((x) => x !== id)));
  }

  async function choose(decider: StreamsDecider) {
    await callApi('POST', '/streams/decider', { decider }).catch(() => null);
    await load();
  }

  if (!view) return <p data-testid="review-slice-state">{failed ? T.unavailable : T.loading}</p>;
  const now = Date.parse(view.now);
  const list = (cards: readonly ReviewCard[]) => (
    <div className="t2f-review__list">
      {cards.map((c) => (
        <Card key={c.videoId} card={c} now={now} busy={busy.has(c.videoId)} error={errors[c.videoId]} marked={c.videoId === wanted} onTap={(choice) => void tap(c, choice)} />
      ))}
    </div>
  );
  const known = [...view.waiting, ...view.decided].some((c) => c.videoId === wanted);
  return (
    <div className="t2f-review" data-testid="review-slice">
      {failed ? <p role="alert">{T.unavailable}</p> : null}
      {wanted && !known ? <p>{T.gone}</p> : null}
      {view.waiting.length ? list(view.waiting) : <p>{T.empty}</p>}
      {view.decided.length ? (
        <>
          <h3>{T.decided}</h3>
          {list(view.decided)}
        </>
      ) : null}
      <div className="t2f-review__decider" role="group" aria-label={T.decider}>
        <span>{T.decider}:</span>
        {DECIDERS.map((d) => (
          <button key={d} type="button" className={d === view.decider ? 't2f-btn--primary' : undefined} aria-pressed={d === view.decider} onClick={() => void choose(d)}>
            {T.deciders[d]}
          </button>
        ))}
        <p>
          {T.deciderHint[view.decider]} {T.judge[view.judge]}
        </p>
      </div>
    </div>
  );
}
