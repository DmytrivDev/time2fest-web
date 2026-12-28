'use client';

import NextLink from 'next/link';
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Button } from '@/components/primitives/Button';
import { Icon } from '@/components/primitives/Icon';
import { ProgressBar } from '@/components/primitives/ProgressBar';
import type { Round } from '@/lib/games/pick';
import { bestKey, defaults, readBest, readSettings, saveBest, settingsFromSearch, settingsQuery, verdict, writeSettings, type Choices, type Settings } from '@/lib/games/store';
import { type GameId, type Level } from '@/lib/games/types';
import { funnelPlay } from '@/lib/analytics/funnel';
import { GameShareButton } from './GameShare';
import { useGameT } from './GameTexts';
import { GamesStyle } from './GamesStyle';
import { styles as s } from './styles.gen';

export interface SettingRow {
  key: string;
  label: string;
  options: { value: string | number; label: string }[];
}
export interface QuestionProps<Q, C extends Choices> {
  q: Q;
  next: Q | undefined;
  settings: Settings<C>;
  /** Викликати один раз: питання завершено, бали 0…100. */
  onScore: (points: number) => void;
  answered: boolean;
  /** Бали й «Далі» після відповіді: гра ставить їх одразу під нею. */
  dock: ReactNode;
}
interface Run<Q, C extends Choices> {
  settings: Settings<C>;
  rounds: Round<Q>[];
  round: number;
  index: number;
  /** Бали за рівнями. */
  scores: number[][];
  answered: boolean;
}
type Phase = 'welcome' | 'loading' | 'unavailable' | 'play' | 'level' | 'result';

export interface GameShellProps<Q, C extends Choices> {
  game: GameId;
  art: ReactNode;
  /** Картки решти ігор під результатом. */
  more: ReactNode;
  /** Дозволені значення налаштувань, перше - типове. */
  choices: C;
  /** Типові значення, що залежать від пристрою (°F у США). */
  base?: () => Partial<Settings<C>>;
  rows: SettingRow[];
  /** Налаштування одним рядком. */
  summary: (settings: Settings<C>) => string[];
  /** Питання за рівнями; порожньо - грати зараз немає з чим (погода недоступна). */
  prepare: (settings: Settings<C>) => Round<Q>[] | Promise<Round<Q>[]>;
  question: (p: QuestionProps<Q, C>) => ReactNode;
}

const never = () => () => undefined;
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);
/** Чи вже в браузері: сервер і перша гідратація бачать типові налаштування. */
const useInBrowser = () => useSyncExternalStore(never, () => true, () => false);

/** Спільний каркас ігор: вітання й налаштування → питання за рівнями → підсумок рівня → результат. */
export function GameShell<Q, C extends Choices>({ game, art, more, choices, base, rows, summary, prepare, question }: GameShellProps<Q, C>) {
  const t = useGameT('common');
  const names = useGameT('names');
  const about = useGameT('about');
  const own = useGameT(game);
  const off = useGameT('unavailable');
  const inBrowser = useInBrowser();
  const [edited, setEdited] = useState<Settings<C> | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `choices` і `base` сталі для гри
  const saved = useMemo(() => (inBrowser ? { ...readSettings(game, choices, { ...defaults(choices), ...base?.() }), ...settingsFromSearch(window.location.search, choices) } : defaults(choices)), [inBrowser, game]);
  const settings = edited ?? saved;
  const [phase, setPhase] = useState<Phase>('welcome');
  const [open, setOpen] = useState(false);
  const [run, setRun] = useState<Run<Q, C> | null>(null);
  const [record, setRecord] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const first = useRef(true);
  const settingsId = useId();

  // Новий екран гри починається згори; фокус - на його початку, щоб клавіатура й зчитувач ішли звідси.
  const screen = phase === 'play' ? `play-${run?.round}-${run?.index}` : phase;
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const el = top.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const y = el.getBoundingClientRect().top;
    // Вище 72 px - під шапкою сайту.
    if (y < 72 || y > 160) el.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [screen]);
  const answered = run?.answered ?? false;
  useEffect(() => {
    if (answered) nextButton.current?.focus({ preventScroll: true });
  }, [answered]);

  /** Посилання «Поділитися»: ті самі налаштування, крім тих, що від пристрою. */
  const query = (of: Settings<C>) => settingsQuery(of, Object.keys(base?.() ?? {}));
  const change = (key: string, value: string | number) => {
    const nextSettings = { ...settings, [key]: value } as Settings<C>;
    setEdited(nextSettings);
    writeSettings(game, nextSettings);
  };
  const start = async () => {
    setPhase('loading');
    setOpen(false);
    setRecord(false);
    const rounds = await prepare(settings);
    if (rounds.length === 0) return setPhase('unavailable');
    setRun({ settings, rounds, round: 0, index: 0, scores: rounds.map(() => []), answered: false });
    setPhase('play');
    funnelPlay(game);
  };
  const onScore = (points: number) =>
    setRun((r) => (r && !r.answered ? { ...r, answered: true, scores: r.scores.map((list, i) => (i === r.round ? [...list, points] : list)) } : r));
  const toResult = (r: Run<Q, C>) => {
    const asked = r.scores.flat().length;
    if (asked === 0) return setPhase('welcome');
    // Рекорд - лише за гру до кінця: інакше одна вдала відповідь була б найкращим результатом.
    const whole = asked === sum(r.rounds.map((x) => x.questions.length));
    setRecord(whole && saveBest(bestKey(game, r.settings), { points: sum(r.scores.flat()), max: asked * 100 }));
    setPhase('result');
  };
  const goNext = () => {
    if (!run) return;
    if (run.index + 1 < run.rounds[run.round]!.questions.length) return setRun({ ...run, index: run.index + 1, answered: false });
    if (run.round + 1 < run.rounds.length) return setPhase('level');
    toResult(run);
  };
  const nextLevel = () => {
    if (!run) return;
    setRun({ ...run, round: run.round + 1, index: 0, answered: false });
    setPhase('play');
  };

  const levelName = (l: Level) => t(`levels.${l}`);
  /** На телефоні налаштування відкриваються під краєм екрана: коли розгорнулись, підводимо їх у видиму частину. */
  const toggleSettings = () => {
    setOpen(!open);
    if (!open) window.setTimeout(() => document.getElementById(settingsId)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 350);
  };

  const best = inBrowser && phase === 'welcome' ? readBest(bestKey(game, settings)) : null;
  const title = (small?: boolean) => <h1 className={small ? s.smallTitle : s.title}>{names(game)}</h1>;
  /** Де я і як повернутись: «Усі ігри › Вгадай сцену» на кожному екрані гри (рішення власника 28.12.2026). */
  const crumbs = (heading?: boolean) => (
    <nav className={s.crumbs} aria-label={t('allGames')}>
      <NextLink href="/games/" className="t2f-focus">
        <Icon name="chevron-left" size={18} />
        {t('allGames')}
      </NextLink>
      <span aria-hidden="true">›</span>
      {heading ? title(true) : <span aria-current="page">{names(game)}</span>}
    </nav>
  );
  const round = run?.rounds[run.round];
  const total = sum(run?.scores.flat() ?? []);
  const gained = run?.scores[run.round]?.at(-1) ?? 0;
  const dock =
    run && round && run.answered ? (
      <div className={s.dock}>
        <p className={s.gain} data-zero={gained === 0 || undefined}>
          +{t('points', { points: gained })}
        </p>
        <Button ref={nextButton} variant="coral" size="lg" onClick={goNext} iconRight="arrow-right">
          {t(run.index + 1 === round.questions.length && run.round + 1 === run.rounds.length ? 'toResult' : 'next')}
        </Button>
      </div>
    ) : null;

  return (
    <div ref={top} tabIndex={-1} className={s.shell} data-game={game} data-phase={phase}>
      <GamesStyle />
      {phase === 'play' ? null : crumbs()}
      {phase === 'welcome' || phase === 'loading' ? (
        <section className={s.welcome}>
          <div className={s.welcomeArt}>{art}</div>
          <div className={s.welcomeText}>
            {title()}
            <p className={s.lead}>{about(game)}</p>
            <ul className={s.rules}>
              {['rule1', 'rule2', 'rule3'].map((k) => (
                <li key={k}>{own(k)}</li>
              ))}
            </ul>
            <p className={s.summary} data-testid="games-summary">
              {summary(settings).join(' · ')}
            </p>
            {best ? <p className={s.best}>{t('best', { points: best.points, max: best.max })}</p> : null}
            <div className={s.actions}>
              <Button variant="coral" size="lg" onClick={() => void start()} loading={phase === 'loading'}>
                {t('start')}
              </Button>
              <Button variant="secondary" size="lg" aria-expanded={open} aria-controls={settingsId} onClick={toggleSettings}>
                {t(open ? 'hide' : 'change')}
              </Button>
              <GameShareButton game={game} query={query(settings)} />
            </div>
          </div>
          <div id={settingsId} className={s.fold} data-open={open} inert={!open}>
            <div className={s.foldInner}>
              <div className={s.settings} role="group" aria-label={t('settings')}>
                {rows.map((row) => (
                  <fieldset key={row.key} className={s.field}>
                    <legend>{row.label}</legend>
                    <div className={s.chips}>
                      {row.options.map((o) => (
                        <label key={o.value} className={s.chip}>
                          <input type="radio" name={`${settingsId}-${row.key}`} checked={settings[row.key] === o.value} onChange={() => change(row.key, o.value)} />
                          <span>{o.label}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {phase === 'unavailable' ? (
        <section className={s.panel} role="status">
          <Icon name="cloud-off" size={32} className={s.panelIcon} />
          {title(true)}
          <h2 className={s.panelTitle}>{off('title')}</h2>
          <p className={s.lead}>{off('text')}</p>
          <div className={s.actions}>
            <Button variant="coral" size="lg" onClick={() => void start()}>
              {off('retry')}
            </Button>
            <Button variant="secondary" size="lg" asChild>
              <NextLink href="/games/">{t('allGames')}</NextLink>
            </Button>
          </div>
        </section>
      ) : null}

      {phase === 'play' && run && round ? (
        <section>
          <header className={s.bar}>
            {crumbs(true)}
            <p className={s.barInfo}>
              <span className={s.levelChip}>{levelName(round.level)}</span>
              <span>{t('of', { n: run.index + 1, total: round.questions.length })}</span>
              <span className={s.barScore} data-testid="games-score">
                {t('points', { points: total })}
              </span>
            </p>
            <Button variant="ghost" compact onClick={() => toResult(run)} className={s.finish}>
              {t('finish')}
            </Button>
            <ProgressBar
              className={s.barProgress}
              label={t('progress')}
              value={run.index + (run.answered ? 1 : 0)}
              max={round.questions.length}
              valueText={t('of', { n: run.index + 1, total: round.questions.length })}
            />
          </header>
          <div key={screen} className={s.question}>
            {question({ q: round.questions[run.index]!, next: round.questions[run.index + 1] ?? run.rounds[run.round + 1]?.questions[0], settings: run.settings, onScore, answered: run.answered, dock })}
          </div>
        </section>
      ) : null}

      {phase === 'level' && run && round ? (
        <section className={s.panel}>
          {title(true)}
          <h2 className={s.panelTitle}>{t('levelDone', { level: levelName(round.level) })}</h2>
          <p className={s.bigScore}>{sum(run.scores[run.round]!)}</p>
          <p className={s.lead}>{t('levelScore', { points: sum(run.scores[run.round]!), max: run.scores[run.round]!.length * 100 })}</p>
          <div className={s.actions}>
            <Button variant="coral" size="lg" onClick={nextLevel}>
              {t('nextLevel', { level: levelName(run.rounds[run.round + 1]!.level) })}
            </Button>
            <Button variant="secondary" size="lg" onClick={() => toResult(run)}>
              {t('finish')}
            </Button>
          </div>
        </section>
      ) : null}

      {phase === 'result' && run ? (
        <Result
          game={game}
          query={query(run.settings)}
          rounds={run.rounds.map((r, i) => ({ level: r.level, points: sum(run.scores[i]!), max: run.scores[i]!.length * 100 })).filter((r) => r.max > 0)}
          record={record}
          more={more}
          onAgain={() => void start()}
          onSettings={() => {
            setPhase('welcome');
            setOpen(true);
          }}
        />
      ) : null}
    </div>
  );
}

function Result({ game, query, rounds, record, more, onAgain, onSettings }: { game: GameId; query: string; rounds: { level: Level; points: number; max: number }[]; record: boolean; more: ReactNode; onAgain: () => void; onSettings: () => void }) {
  const t = useGameT('common');
  const names = useGameT('names');
  const points = sum(rounds.map((r) => r.points));
  const max = sum(rounds.map((r) => r.max));
  const v = verdict(points, max);
  return (
    <>
      <section className={s.panel} data-testid="games-result" data-verdict={v}>
        <h1 className={s.smallTitle}>{names(game)}</h1>
        <h2 className={s.verdict}>{t(`verdict.v${v}`)}</h2>
        <p className={s.lead}>{t(`verdict.v${v}Text`)}</p>
        <p className={s.bigScore}>{points}</p>
        <p className={s.ofMax}>{t('levelScore', { points, max })}</p>
        {record ? (
          <p className={s.record}>
            <Icon name="star" size={18} />
            {t('newBest')}
          </p>
        ) : null}
        {rounds.length > 1 ? (
          <dl className={s.levels}>
            {rounds.map((r) => (
              <div key={r.level}>
                <dt>{t(`levels.${r.level}`)}</dt>
                <dd>
                  <span className={s.meter} aria-hidden="true">
                    <span style={{ width: `${(100 * r.points) / r.max}%` }} />
                  </span>
                  {t('of', { n: r.points, total: r.max })}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
        <div className={s.actions}>
          <Button variant="coral" size="lg" onClick={onAgain}>
            {t('again')}
          </Button>
          <GameShareButton game={game} query={query} result={{ points, max }} />
          <Button variant="secondary" size="lg" onClick={onSettings}>
            {t('change')}
          </Button>
        </div>
      </section>
      <h2 className={s.moreTitle}>{t('more')}</h2>
      {more}
    </>
  );
}
