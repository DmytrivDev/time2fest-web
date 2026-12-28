'use client';

import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useLocale } from 'next-intl';
import { Button } from '@/components/primitives/Button';
import { Flag } from '@/components/primitives/Flag';
import { Icon } from '@/components/primitives/Icon';
import { useReducedMotion } from '@/lib/a11y/reducedMotion';
import { orderPoints, orderRounds, move, movedIndex, type OrderQuestion } from '@/lib/games/order';
import { unpackUnits } from '@/lib/games/pack';
import { unitName, type GameUnit } from '@/lib/games/types';
import { GameShell, type QuestionProps } from './GameShell';
import { useGameT } from './GameTexts';
import { countRow, levelAndCount, levelRow } from './settings';
import { styles as g } from './styles.gen';

const CHOICES = { size: [4, 2, 8], level: ['all', 'easy', 'medium', 'hard'], count: [8, 16], direction: ['ltr', 'rtl'] } as const;

/** «Розстав за Новим роком». */
export function OrderGame({ packed, art, more }: { packed: string; art: ReactNode; more: ReactNode }) {
  const units = unpackUnits(packed);
  const c = useGameT('common');
  const t = useGameT('order');
  return (
    <GameShell
      game="order"
      art={art}
      more={more}
      choices={CHOICES}
      rows={[
        { key: 'size', label: t('size'), options: [2, 4, 8].map((value) => ({ value, label: String(value) })) },
        levelRow(c),
        countRow(c, CHOICES.count),
        { key: 'direction', label: t('direction'), options: CHOICES.direction.map((value) => ({ value, label: t(`directions.${value}`) })) },
      ]}
      summary={(o) => [t('sizeSummary', { count: o.size }), ...levelAndCount(c, o), t(`directions.${o.direction}`)]}
      prepare={(o) => orderRounds(units, o)}
      question={(p) => <Order {...p} />}
    />
  );
}

/** Скільки пікселів палець має пройти, щоб це було перетягування, а не дотик. */
const DRAG_PX = 8;
/** Наскільки далеко від ряду картка ще «над місцем». */
const AWAY_PX = 60;

interface Slot {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Найдовше слово підпису: від нього залежить кегль на вузькій картці, щоб слово не рвалось. */
const longest = (u: GameUnit) => Math.max(...`${u.country} ${u.multi ? u.city : ''}`.split(/[\s-]+/).map((w) => w.length));

function Order({ q, settings, onScore, answered, dock }: QuestionProps<OrderQuestion, typeof CHOICES>) {
  const t = useGameT('order');
  const locale = useLocale();
  const calm = useReducedMotion();
  const [cards, setCards] = useState(q.start);
  const [mine, setMine] = useState<GameUnit[]>([]);
  const [picked, setPicked] = useState<number | null>(null);
  /** Картка в повітрі: звідки взято і яке місце під нею зараз (поза рядом - своє). */
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const live = useRef<{ id: number; x: number; y: number; from: number; moved: boolean } | null>(null);
  const skipClick = useRef(false);
  const grid = useRef<HTMLOListElement>(null);
  const before = useRef(new Map<string, DOMRect>());
  /** Місця в ряду відносно нього самого - такі, як були, коли картку підняли. */
  const [slots, setSlots] = useState<Slot[]>([]);

  const cells = () => [...(grid.current?.querySelectorAll<HTMLElement>('[data-card]') ?? [])];
  /** Запам'ятати, де картки зараз: після зміни вони плавно переїдуть. */
  const remember = () => {
    before.current = new Map(cells().map((el) => [el.dataset.card!, el.getBoundingClientRect()]));
  };
  useLayoutEffect(() => {
    if (!calm)
      for (const el of cells()) {
        const was = before.current.get(el.dataset.card!);
        const now = el.getBoundingClientRect();
        if (was && (was.x !== now.x || was.y !== now.y))
          el.animate([{ transform: `translate(${was.x - now.x}px, ${was.y - now.y}px)` }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
      }
    before.current = new Map();
  }, [cards, calm]);

  const put = (from: number, to: number) => {
    remember();
    setCards(move(cards, from, to));
  };
  const tap = (i: number) => {
    if (skipClick.current) return void (skipClick.current = false);
    if (picked === null) return setPicked(i);
    if (picked !== i) put(picked, i);
    setPicked(null);
  };
  const onKey = (e: KeyboardEvent, i: number) => {
    // У напрямку «справа наліво» наступне місце - ліворуч.
    const ahead = settings.direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const back = settings.direction === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    const to = e.key === ahead || e.key === 'ArrowDown' ? i + 1 : e.key === back || e.key === 'ArrowUp' ? i - 1 : null;
    if (e.key === 'Escape') setPicked(null);
    if (to === null || to < 0 || to >= cards.length) return;
    e.preventDefault();
    if (picked === i) {
      put(i, to);
      setPicked(to);
    }
    // Картку пересунуто: фокус лишається на ній (ключ картки сталий); інакше - на сусідній.
    else cells()[to]?.focus();
  };

  /** Найближче місце під пальцем; далеко від ряду - `null`. */
  const slotAt = (list: readonly Slot[], x: number, y: number): number | null => {
    const box = grid.current?.getBoundingClientRect();
    if (!box || x < box.left - AWAY_PX || x > box.right + AWAY_PX || y < box.top - AWAY_PX || y > box.bottom + AWAY_PX) return null;
    const far = list.map((r) => Math.hypot(x - box.left - r.x - r.w / 2, y - box.top - r.y - r.h / 2));
    return far.indexOf(Math.min(...far));
  };
  const onDown = (e: PointerEvent<HTMLElement>, from: number) => {
    skipClick.current = false;
    if (answered || e.button !== 0) return;
    live.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent<HTMLElement>) => {
    const d = live.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < DRAG_PX) return;
    let list = slots;
    if (!d.moved) {
      d.moved = true;
      const box = grid.current!.getBoundingClientRect();
      list = cells().map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height };
      });
      setSlots(list);
      setPicked(null);
    }
    e.currentTarget.style.translate = `${dx}px ${dy}px`;
    const to = slotAt(list, e.clientX, e.clientY) ?? d.from;
    if (drag?.from !== d.from || drag.to !== to) setDrag({ from: d.from, to });
  };
  const onUp = (e: PointerEvent<HTMLElement>, cancelled = false) => {
    const d = live.current;
    if (!d || d.id !== e.pointerId) return;
    live.current = null;
    if (!d.moved) return;
    skipClick.current = true;
    const to = (cancelled ? null : slotAt(slots, e.clientX, e.clientY)) ?? d.from;
    remember();
    e.currentTarget.style.translate = '';
    setDrag(null);
    setCards(move(cards, d.from, to));
  };
  /** Поки картка в повітрі, решта вже стоїть так, ніби її покладено: порожнє місце - те, куди вона ляже. */
  const shift = (i: number): CSSProperties | undefined => {
    if (!drag || i === drag.from) return undefined;
    const a = slots[i];
    const b = slots[movedIndex(i, drag.from, drag.to)];
    return a && b ? { transform: `translate(${b.x - a.x}px, ${b.y - a.y}px)` } : undefined;
  };
  const gap = drag ? slots[drag.to] : undefined;

  const check = () => {
    remember();
    setMine(cards);
    setCards(q.right);
    setPicked(null);
    onScore(orderPoints(cards, q.right));
  };
  const right = mine.filter((u, i) => u.key === q.right[i]!.key).length;
  // Година, коли північ прийде туди, - за годинником гравця.
  const time = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

  return (
    <div>
      <h2 className={g.ask}>{t('question')}</h2>
      {answered ? (
        <p className={g.verdictLine} data-right={right === cards.length} role="status">
          <Icon name={right === cards.length ? 'check-circle' : 'info'} size={22} />
          {right === cards.length ? t('perfect') : t('partly', { right, total: cards.length })}
        </p>
      ) : (
        <>
          <p className={g.orderHelp}>{picked !== null ? t('picked', { place: unitName(cards[picked]!) }) : t('help')}</p>
          <p className="sr-only">{t('keyboard')}</p>
        </>
      )}
      {answered ? <p className={g.orderHelp}>{t('note')}</p> : null}
      <div className={g.orderEnds} data-size={cards.length} data-direction={settings.direction} aria-hidden="true">
        <span>{t('first')}</span>
        <i />
        <span>{t('last')}</span>
      </div>
      <ol ref={grid} className={g.orderGrid} data-size={cards.length} data-direction={settings.direction} data-dragging={drag ? true : undefined} data-testid="games-order">
        {cards.map((u, i) => {
          const place = mine.findIndex((m) => m.key === u.key);
          const ok = place === i;
          const n = drag ? movedIndex(i, drag.from, drag.to) : i;
          return (
            <li key={u.key} className={g.orderCell} data-lifted={drag?.from === i || undefined} style={{ '--long': longest(u), ...shift(i) } as CSSProperties}>
              <button
                type="button"
                data-card={u.key}
                className={`t2f-focus ${g.orderCard}`}
                aria-label={t('place', { place: unitName(u), n: i + 1, total: cards.length })}
                aria-pressed={answered ? undefined : picked === i}
                data-picked={picked === i || undefined}
                data-dragging={drag?.from === i || undefined}
                data-state={answered ? (ok ? 'right' : 'wrong') : undefined}
                disabled={answered}
                onClick={() => tap(i)}
                onKeyDown={(e) => onKey(e, i)}
                onPointerDown={(e) => onDown(e, i)}
                onPointerMove={onMove}
                onPointerUp={(e) => onUp(e)}
                onPointerCancel={(e) => onUp(e, true)}
              >
                <span className={g.orderSlot}>
                  <b>{n + 1}</b>
                  <i>{n === 0 ? t('first') : n === cards.length - 1 ? t('last') : null}</i>
                </span>
                {answered ? null : <Grip />}
                <Flag code={u.flag} diameter={40} decorative className={g.orderFlag} />
                <span className={g.orderText}>
                  <span className={g.orderName}>{u.country}</span>
                  {u.multi ? <span className={g.orderCity}>{u.city}</span> : null}
                </span>
                {answered ? (
                  <span className={g.orderAfter}>
                    <span>{time.format(u.midnight)}</span>
                    {ok ? null : <em>{t('yours', { n: place + 1 })}</em>}
                  </span>
                ) : null}
                {answered && ok ? <Icon name="check" size={20} className={g.orderMark} /> : null}
              </button>
            </li>
          );
        })}
        {gap ? <li role="presentation" className={g.orderGap} style={{ left: gap.x, top: gap.y, width: gap.w, height: gap.h }} /> : null}
      </ol>
      {cards.length > 2 ? <p className={g.orderTail} aria-hidden="true">{t('last')}</p> : null}
      {dock ?? (
        <div className={g.dock}>
          <Button variant="coral" size="lg" onClick={check}>
            {t('check')}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Шість крапок - знак «це можна тягнути». */
function Grip() {
  return (
    <svg viewBox="0 0 12 20" fill="currentColor" aria-hidden="true" focusable="false" className={g.orderGrip}>
      {[4, 10, 16].flatMap((y) => [3, 9].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.7" />))}
    </svg>
  );
}
