'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { useLocale } from 'next-intl';
import { Button } from '@/components/primitives/Button';
import { Flag, roundFlagSrc } from '@/components/primitives/Flag';
import { Icon } from '@/components/primitives/Icon';
import { narrowed, sceneRounds, typingPoints, type SceneQuestion } from '@/lib/games/scene';
import type { SearchRow } from '@/lib/games/search';
import { unpackUnits } from '@/lib/games/pack';
import { sceneName, type GameUnit } from '@/lib/games/types';
import { utcLabel } from '@/lib/i18n/time';
import { GameShell, type QuestionProps } from './GameShell';
import { useGameT } from './GameTexts';
import { PlaceName, ScenePicture, preloadScene } from './Place';
import { countRow, levelAndCount, levelRow } from './settings';
import { styles as g } from './styles.gen';

const CHOICES = { mode: ['options', 'typing'], level: ['all', 'easy', 'medium', 'hard'], count: [8, 16, 'all'] } as const;
type Props = QuestionProps<SceneQuestion, typeof CHOICES>;

/** «Вгадай сцену». */
export function SceneGame({ packed, art, more }: { packed: string; art: ReactNode; more: ReactNode }) {
  const units = unpackUnits(packed);
  const c = useGameT('common');
  const t = useGameT('scene');
  return (
    <GameShell
      game="scene"
      art={art}
      more={more}
      choices={CHOICES}
      rows={[{ key: 'mode', label: t('mode'), options: CHOICES.mode.map((value) => ({ value, label: t(`modes.${value}`) })) }, levelRow(c), countRow(c, CHOICES.count)]}
      summary={(o) => [t(`modes.${o.mode}`), ...levelAndCount(c, o)]}
      prepare={(o) => sceneRounds(units, o)}
      question={(p) => (p.settings.mode === 'options' ? <Options {...p} /> : <Typing {...p} units={units} />)}
    />
  );
}

function Verdict({ right, unit }: { right: boolean; unit: GameUnit }) {
  const t = useGameT('scene');
  return (
    <p className={g.verdictLine} data-right={right} role="status">
      <Icon name={right ? 'check-circle' : 'info'} size={22} />
      {t(right ? 'right' : 'wrong', { place: sceneName(unit) })}
    </p>
  );
}

function Options({ q, next, onScore, answered, dock }: Props) {
  const t = useGameT('scene');
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => preloadScene(next?.answer), [next]);
  return (
    <div className={g.sceneGrid}>
      <ScenePicture unit={q.answer} alt={answered ? sceneName(q.answer) : t('alt')} className={g.scenePicture}>
        {answered ? <PlaceName unit={q.answer} scene /> : null}
      </ScenePicture>
      <div className={g.sceneSide}>
        <h2 className={g.ask}>{t('question')}</h2>
        <ul className={g.sceneOptions}>
          {q.options.map((u) => (
            <li key={u.key}>
              <button
                type="button"
                className={`t2f-focus ${g.sceneOption}`}
                disabled={answered}
                data-state={!answered ? undefined : u.key === q.answer.key ? 'right' : u.key === picked ? 'wrong' : 'rest'}
                data-unit={u.key}
                onClick={() => {
                  setPicked(u.key);
                  onScore(u.key === q.answer.key ? 100 : 0);
                }}
              >
                <Flag code={u.flag} diameter={24} decorative />
                <span>{sceneName(u)}</span>
                {answered && u.key === q.answer.key ? <Icon name="check" size={20} /> : answered && u.key === picked ? <Icon name="close" size={20} /> : null}
              </button>
            </li>
          ))}
        </ul>
        {answered ? <Verdict right={picked === q.answer.key} unit={q.answer} /> : null}
        {dock}
      </div>
    </div>
  );
}

/**
 * Місце на екрані, яке лишила клавіатура телефона (`visualViewport`): iOS не зменшує сторінку, а зсуває її під клавіатуру,
 * тож сцена, поле й список стають шаром рівно на видиму частину.
 */
function useVisibleArea(on: boolean): CSSProperties | undefined {
  const [area, setArea] = useState<CSSProperties>();
  useEffect(() => {
    if (!on) return;
    const vv = window.visualViewport;
    const root = document.documentElement;
    const update = () =>
      setArea((was) => {
        const now = { top: vv?.offsetTop ?? 0, height: vv?.height ?? window.innerHeight };
        return was?.top === now.top && was.height === now.height ? was : now;
      });
    const overflow = root.style.overflow;
    root.style.overflow = 'hidden';
    update();
    // Android міняє висоту ще й після останньої події (панель автозаповнення, рядок адреси): міряємо, поки поле відкрите.
    const again = window.setInterval(update, 400);
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    return () => {
      root.style.overflow = overflow;
      window.clearInterval(again);
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
    };
  }, [on]);
  return on ? area : undefined;
}

/** Пошук готують один раз на гру: у наступних питаннях список є одразу. */
let loaded: { rows: SearchRow[]; search: (rows: readonly SearchRow[], q: string) => GameUnit[] } | null = null;

function Typing({ q, next, onScore, answered, dock, units }: Props & { units: GameUnit[] }) {
  const t = useGameT('scene');
  const locale = useLocale();
  const [engine, setEngine] = useState(loaded);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const [tried, setTried] = useState<GameUnit[]>([]);
  /** Помилки й «не знаю» разом. */
  const [wrong, setWrong] = useState(0);
  const [layer, setLayer] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const area = useVisibleArea(layer && !answered);

  useEffect(() => preloadScene(next?.answer), [next]);
  // Назви 4 мовами - окремий файл, лише для цього режиму.
  useEffect(() => {
    let on = true;
    void import('@/lib/games/search').then((m) => {
      loaded ??= { rows: m.searchRows(units, locale), search: m.search };
      if (on) setEngine(loaded);
    });
    return () => {
      on = false;
    };
  }, [units, locale]);

  const hints = Math.min(wrong, 2);
  const allowed = useMemo(() => new Set(narrowed(units, q.answer, tried.map((u) => u.key), hints).map((u) => u.key)), [units, q, tried, hints]);
  const found = useMemo(() => engine?.search(engine.rows, query).filter((u) => allowed.has(u.key)) ?? [], [engine, query, allowed]);

  const finish = (points: number) => {
    setLayer(false);
    input.current?.blur();
    onScore(points);
  };
  const miss = (u?: GameUnit) => {
    if (u) setTried([...tried, u]);
    setWrong(wrong + 1);
    setQuery('');
    setActive(-1);
    list.current?.scrollTo({ top: 0 });
    if (wrong + 1 > 2) finish(0);
  };
  const pick = (u: GameUnit) => (u.key === q.answer.key ? finish(typingPoints(wrong)) : miss(u));

  const move = useCallback(
    (to: number) => {
      setActive(to);
      list.current?.children[to]?.scrollIntoView({ block: 'nearest' });
    },
    [setActive],
  );
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (found.length > 0) move((active + (e.key === 'ArrowDown' ? 1 : active < 0 ? 0 : -1) + found.length) % found.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      // Без вибору стрілками Enter бере єдиний збіг або перший - коли щось введено.
      const u = found[active] ?? (query.trim() ? found[0] : undefined);
      if (u) pick(u);
    } else if (e.key === 'Escape') {
      if (query) setQuery('');
      else setLayer(false);
    }
  };

  const last = tried.at(-1);
  if (answered)
    return (
      <div className={g.sceneGrid}>
        <ScenePicture unit={q.answer} alt={sceneName(q.answer)} className={g.scenePicture}>
          <PlaceName unit={q.answer} scene />
        </ScenePicture>
        <div className={g.sceneSide}>
          <Verdict right={wrong < 3} unit={q.answer} />
          {tried.length > 0 ? <Tried units={tried} /> : null}
          {dock}
        </div>
      </div>
    );
  return (
    <div className={g.sceneGrid} data-layer={layer || undefined} style={area}>
      <ScenePicture unit={q.answer} alt={t('alt')} className={g.scenePicture} />
      <div className={g.sceneSide}>
        <h2 className={g.ask}>{t('question')}</h2>
        <div className={g.sceneStatus} role="status">
          {hints > 0 ? (
            <p className={g.sceneHint}>
              {last && tried.length === wrong ? <strong>{t('notThis', { place: sceneName(last) })} </strong> : null}
              <span className={g.sceneHintFull}>
                {hints === 1 ? t('hintContinent', { continent: t(`continents.${q.answer.continent}`) }) : t('hintZone', { utc: utcLabel(q.answer.offset) })}
              </span>
              {/* Над клавіатурою - коротко, на небі сцени. */}
              <span className={g.sceneHintShort}>{hints === 1 ? t(`continents.${q.answer.continent}`) : utcLabel(q.answer.offset)}</span>
            </p>
          ) : null}
        </div>
        <div className={g.sceneFieldRow}>
          <label className={g.sceneSearchField}>
            <span className="sr-only">{t('field')}</span>
            <Icon name="search" size={20} />
            <input
              ref={input}
              className="t2f-focus"
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls={`${id}-list`}
              aria-autocomplete="list"
              aria-activedescendant={found[active] ? `${id}-${active}` : undefined}
              placeholder={t('placeholder')}
              value={query}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="done"
              onFocus={() => {
                if (window.matchMedia('(max-width: 1023px)').matches) setLayer(true);
              }}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(-1);
                list.current?.scrollTo({ top: 0 });
              }}
              onKeyDown={onKey}
            />
          </label>
          <button type="button" className={`t2f-focus ${g.sceneClose}`} aria-label={t(wrong < 2 ? 'giveHint' : 'giveUp')} onMouseDown={(e) => e.preventDefault()} onClick={() => miss()}>
            <Icon name="help" size={22} />
          </button>
          <button
            type="button"
            className={`t2f-focus ${g.sceneClose}`}
            aria-label={t('close')}
            onClick={() => {
              setLayer(false);
              input.current?.blur();
            }}
          >
            <Icon name="close" size={22} />
          </button>
        </div>
        <ul ref={list} id={`${id}-list`} role="listbox" aria-label={t('list')} className={g.sceneList} data-testid="games-answers">
          {found.map((u, i) => (
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- клавіатура ходить списком із поля (aria-activedescendant)
            <li
              key={u.key}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              tabIndex={-1}
              data-unit={u.key}
              // Торкання списку не забирає фокус у поля: клавіатура не стрибає.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(u)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- 300 прапорів: лише видимі (`Flag` вантажить одразу) */}
              <img src={roundFlagSrc(u.flag)} alt="" loading="lazy" decoding="async" />
              <span>{sceneName(u)}</span>
            </li>
          ))}
          {engine && found.length === 0 ? <li className={g.sceneNothing}>{t('nothing')}</li> : null}
        </ul>
        <div className={g.sceneFoot}>
          <Button variant="ghost" onClick={() => miss()} onMouseDown={(e) => e.preventDefault()} className={g.sceneDunno}>
            {t(wrong < 2 ? 'giveHint' : 'giveUp')}
          </Button>
          <span className={g.sceneCount}>{engine ? t('found', { count: found.length }) : null}</span>
        </div>
      </div>
    </div>
  );
}

/** Що вже називали. */
function Tried({ units }: { units: GameUnit[] }) {
  return (
    <ul className={g.sceneTried}>
      {units.map((u) => (
        <li key={u.key}>
          <Flag code={u.flag} diameter={18} decorative />
          {sceneName(u)}
        </li>
      ))}
    </ul>
  );
}
