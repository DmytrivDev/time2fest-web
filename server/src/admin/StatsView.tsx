'use client';
/**
 * «Статистика» view: pure snapshot → markup plus the chart switches. The look is the site's dark theme whatever the admin
 * theme is (`.t2f-stats` in `custom.css`). One series at a time, so the chart needs no legend: its tab names it.
 */
import { useState, type ReactNode } from 'react';
import { levelOf } from '../domain/stats/series';
import { CHART_METRICS, CHART_STEPS, type ChartMetric, type ChartStep, type CountryRow, type LoadLevel, type Series, type StatsSnapshot } from '../stats/schema';
import { kyivTime } from './format';
import { LEVEL_TEXT, METRIC_TEXT, STATS_TEXT as T, STEP_TEXT } from './statsText';

export interface StatsViewProps {
  snapshot: StatsSnapshot;
  enabled: boolean;
  now: number;
  message?: string;
  initialMetric?: ChartMetric;
  initialStep?: ChartStep;
  onToggle?: (enabled: boolean) => void;
}

const STALE_MS = 5 * 60_000;
const TOP = 8;
const FLAGS = 'https://time2fest.com/mail/flags';

const num = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
const money = (cents: number): string => `$${num(Math.floor(cents / 100))}${cents % 100 ? `.${String(cents % 100).padStart(2, '0')}` : ''}`;
const HM = new Intl.DateTimeFormat('uk-UA', { timeZone: 'Europe/Kyiv', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const hm = (ms: number): string => HM.format(new Date(ms));

let names: Intl.DisplayNames | undefined;
function countryName(c: string): string {
  if (!/^[A-Z]{2}$/.test(c) || c === 'XX') return T.unknownCountry;
  names ??= new Intl.DisplayNames(['uk'], { type: 'region' });
  return names.of(c) ?? c;
}

function Panel({ id, title, note, missing, className, aside, children }: { id: string; title: string; note?: ReactNode; missing?: boolean; className?: string; aside?: ReactNode; children?: ReactNode }) {
  return (
    <section className={`t2f-st-panel${className ? ` ${className}` : ''}`} data-testid={`stats-${id}`}>
      <div className="t2f-st-panel__head">
        <div>
          <h3>{title}</h3>
          {note ? <p className="t2f-st-note">{note}</p> : null}
        </div>
        {aside}
      </div>
      {missing ? <p className="t2f-st-note" data-testid={`stats-${id}-missing`}>{T.blockFailed}</p> : children}
    </section>
  );
}

function Rows({ rows }: { rows: readonly { label: string; value: ReactNode; sub?: ReactNode; quiet?: boolean }[] }) {
  return (
    <dl className="t2f-st-rows">
      {rows.map((r) => (
        <div key={r.label} className={r.quiet ? 'is-quiet' : undefined}>
          <dt>{r.label}</dt>
          <dd>
            <b>{r.value}</b>
            {r.sub ? <span>{r.sub}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const plus = (n: number): string | undefined => (n > 0 ? `+${num(n)} ${T.todayShort}` : undefined);

function Seg<K extends string>({ label, value, options, onChange }: { label: string; value: K; options: readonly { key: K; label: string }[]; onChange: (k: K) => void }) {
  return (
    <div className="t2f-st-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.key} type="button" aria-pressed={o.key === value} onClick={() => onChange(o.key)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A clean top for the axis: 1, 2, 5 × 10ⁿ steps, at least 4. */
function axisTop(max: number): number {
  if (max <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(max));
  const m = [1, 2, 4, 5, 8, 10].find((x) => x * p >= max) ?? 10;
  return m * p;
}

const EVERY: Record<ChartStep, number> = { hour: 12, ten: 36, minute: 30 };

function Chart({ series, step, metric }: { series: Series; step: ChartStep; metric: ChartMetric }) {
  const [at, setAt] = useState<number | null>(null);
  const top = axisTop(Math.max(0, ...series.n));
  const last = series.n.length - 1;
  const time = (i: number) => series.from + i * series.stepMs;
  const label = (i: number) => (step === 'minute' ? hm(time(i)) : `${kyivTime(time(i))} - ${hm(time(i + 1))}`);
  const pick = (clientX: number, box: DOMRect) => setAt(Math.min(last, Math.max(0, Math.floor(((clientX - box.left) / box.width) * series.n.length))));
  const shown = at === null ? null : { left: ((at + 0.5) / series.n.length) * 100, n: series.n[at] ?? 0, text: label(at) };
  return (
    <div className="t2f-st-chart" data-testid="stats-chart" data-step={step} data-metric={metric}>
      <div className="t2f-st-chart__axis" aria-hidden="true">
        {[top, top / 2, 0].map((v) => (
          <span key={v}>{num(v)}</span>
        ))}
      </div>
      <div
        className="t2f-st-chart__plot"
        role="img"
        tabIndex={0}
        aria-label={`${METRIC_TEXT[metric].label}: ${STEP_TEXT[step].range}`}
        onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerDown={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setAt(null)}
        onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          setAt((v) => Math.min(last, Math.max(0, (v ?? last + 1) + (e.key === 'ArrowLeft' ? -1 : 1))));
        }}
      >
        <i className="t2f-st-grid" style={{ bottom: '100%' }} />
        <i className="t2f-st-grid" style={{ bottom: '50%' }} />
        <div className={`t2f-st-bars${series.n.length > 60 ? ' is-dense' : ''}`}>
          {series.n.map((n, i) => (
            <span key={time(i)} className={i === at ? 'is-on' : undefined}>
              <i style={{ height: n > 0 ? `max(2px, ${(n / top) * 100}%)` : 0 }} />
            </span>
          ))}
        </div>
        {shown ? (
          <div className="t2f-st-tip" style={shown.left > 50 ? { right: `${100 - shown.left}%` } : { left: `${shown.left}%` }}>
            <b>{num(shown.n)}</b> {METRIC_TEXT[metric].unit}
            <span>{shown.text}</span>
          </div>
        ) : null}
      </div>
      <div className="t2f-st-chart__times" aria-hidden="true">
        {series.n.map((_, i) => ((last - i) % EVERY[step] === 0 && i > 0 ? <span key={i} className={i === last ? 'is-last' : undefined} style={{ left: `${((i + 0.5) / series.n.length) * 100}%` }}>{hm(time(i))}</span> : null))}
      </div>
    </div>
  );
}

function ChartPanel({ snapshot, metric0, step0 }: { snapshot: StatsSnapshot; metric0: ChartMetric; step0: ChartStep }) {
  const [metric, setMetric] = useState<ChartMetric>(metric0);
  const [step, setStep] = useState<ChartStep>(step0);
  const series = snapshot.charts[metric]?.[step];
  const sum = series?.n.reduce((a, b) => a + b, 0) ?? 0;
  const head = metric === 'online' ? `найбільше: ${num(Math.max(0, ...(series?.n ?? [])))}` : `усього: ${num(sum)}`;
  return (
    <section className="t2f-st-panel t2f-st-wide" data-testid="stats-charts">
      <div className="t2f-st-controls">
        <Seg label="Що показати" value={metric} onChange={setMetric} options={CHART_METRICS.map((key) => ({ key, label: METRIC_TEXT[key].label }))} />
        <Seg label="Крок графіка" value={step} onChange={setStep} options={CHART_STEPS.map((key) => ({ key, label: STEP_TEXT[key].label }))} />
      </div>
      <p className="t2f-st-note">{`${STEP_TEXT[step].range}${series ? ` · ${head}` : ''}`}</p>
      {series ? (
        <>
          <Chart key={`${metric}-${step}`} series={series} step={step} metric={metric} />
          <details className="t2f-st-table">
            <summary>{T.table}</summary>
            <div>
              <table>
                <thead>
                  <tr>
                    <th>{T.time}</th>
                    <th>{METRIC_TEXT[metric].label}</th>
                  </tr>
                </thead>
                <tbody>
                  {series.n.map((n, i) => [series.from + i * series.stepMs, n] as const).reverse().map(([ms, n]) => (
                    <tr key={ms}>
                      <td>{kyivTime(ms)}</td>
                      <td>{num(n)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      ) : (
        <p className="t2f-st-note">{T.blockFailed}</p>
      )}
    </section>
  );
}

function CountryList({ rows }: { rows: readonly CountryRow[] }) {
  const max = Math.max(1, ...rows.map((r) => r.people));
  return (
    <ol className="t2f-st-countries">
      {rows.map((r) => (
        <li key={r.c}>
          {/^[A-Z]{2}$/.test(r.c) && r.c !== 'XX' ? (
            <img src={`${FLAGS}/${r.c.toLowerCase()}.png`} alt="" width={20} height={20} loading="lazy" />
          ) : (
            <i className="t2f-st-noflag" />
          )}
          <span>{countryName(r.c)}</span>
          <b>{num(r.people)}</b>
          <i className="t2f-st-bar">
            <i style={{ width: `${(r.people / max) * 100}%` }} />
          </i>
        </li>
      ))}
    </ol>
  );
}

function Countries({ visits }: { visits: StatsSnapshot['visits'] }) {
  const [range, setRange] = useState<'today' | 'total'>('today');
  const rows = visits === null ? [] : range === 'today' ? visits.countriesToday : visits.countriesTotal;
  const rest = rows.slice(TOP);
  return (
    <Panel
      id="countries"
      title={T.countries}
      note={`${T.countriesNote}, ${range === 'today' ? T.today : `${T.total} (${T.sumOfDays})`}`}
      missing={visits === null}
      aside={<Seg label="За який час" value={range} onChange={setRange} options={[{ key: 'today', label: 'Сьогодні' }, { key: 'total', label: 'Увесь час' }]} />}
    >
      {rows.length === 0 ? <p className="t2f-st-note">{T.countriesEmpty}</p> : <CountryList rows={rows.slice(0, TOP)} />}
      {rest.length > 0 ? (
        <details className="t2f-st-more">
          <summary>{`${T.more}: ${rest.length} (${num(rest.reduce((a, r) => a + r.people, 0))})`}</summary>
          <CountryList rows={rest} />
        </details>
      ) : null}
    </Panel>
  );
}

const mailLevel = (sent: number, ceiling: number): LoadLevel => (sent >= ceiling * 0.9 ? 'high' : sent >= ceiling * 0.75 ? 'busy' : 'calm');

function Meter({ label, value, level, text }: { label: string; value: number | null; level: LoadLevel; text: string }) {
  const v = Math.min(100, Math.max(0, value ?? 0));
  return (
    <div className="t2f-st-meter" data-level={level}>
      <span>{label}</span>
      <b>{text}</b>
      <i role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)}>
        <i style={{ width: `${v}%` }} />
      </i>
    </div>
  );
}

function Spark({ series }: { series: Series | undefined }) {
  if (!series || series.n.length < 2) return null;
  const max = Math.max(1, ...series.n);
  const pts = series.n.map((n, i) => `${((i / (series.n.length - 1)) * 100).toFixed(2)},${(38 - (n / max) * 34).toFixed(2)}`).join(' ');
  return (
    <div className="t2f-st-spark" aria-hidden="true">
      <svg viewBox="0 0 100 40" preserveAspectRatio="none">
        <polygon points={`0,40 ${pts} 100,40`} />
        <polyline points={pts} vectorEffect="non-scaling-stroke" />
      </svg>
      <span>{T.onlineTrend}</span>
    </div>
  );
}

function DayTile({ id, title, note, today, yesterday, total, totalNote }: { id: string; title: string; note: string; today: number; yesterday: number | null; total: number; totalNote?: string }) {
  return (
    <section className="t2f-st-panel t2f-st-day" data-testid={`stats-${id}`}>
      <h3>{title}</h3>
      <p className="t2f-st-note">{note}</p>
      <p className="t2f-st-big">
        {num(today)} <span>{T.today}</span>
      </p>
      <dl className="t2f-st-pair">
        <div>
          <dt>{T.yesterday}</dt>
          <dd>{yesterday === null ? '-' : num(yesterday)}</dd>
        </div>
        <div>
          <dt>{totalNote ? `${T.total}, ${totalNote}` : T.total}</dt>
          <dd>{num(total)}</dd>
        </div>
      </dl>
    </section>
  );
}

export function StatsView({ snapshot: s, enabled, now, message, initialMetric = 'comments', initialStep = 'hour', onToggle }: StatsViewProps) {
  const stale = enabled && now - s.at > STALE_MS;
  const v = s.visits;
  const silent = enabled && v?.lastAt != null && now - v.lastAt > 2 * STALE_MS;
  const paid = s.pass ? s.pass.bought.count + s.pass.gifted.count : 0;
  return (
    <div className="t2f-stats" data-testid="stats-view">
      <div className="t2f-st-top">
        <p data-testid="stats-updated">
          {stale ? <b className="is-warn">{`▲ ${T.stale} ${kyivTime(s.at)}`}</b> : <><b>{`${T.updated} ${hm(s.at)}`}</b>{enabled ? ` · ${T.updatedNote}` : ''}</>}
        </p>
        {onToggle ? (
          <button type="button" className="t2f-st-switch" data-testid="stats-toggle" onClick={() => onToggle(!enabled)}>
            {enabled ? T.turnOff : T.turnOn}
          </button>
        ) : null}
      </div>
      {!enabled ? <p role="status" className="t2f-st-alert">{T.off}</p> : null}
      {message ? <p role="alert" className="t2f-st-alert">{message}</p> : null}

      <div className="t2f-st-grid3">
        <section className="t2f-st-panel t2f-st-online" data-testid="stats-online">
          <h3><i className="t2f-st-dot" />{T.online}</h3>
          <p className="t2f-st-hero">{s.online ? num(s.online.people) : '-'}</p>
          <p className="t2f-st-note">{s.online ? T.onlineNote : T.blockFailed}</p>
          <Spark series={s.charts.online?.minute} />
        </section>
        {v ? (
          <>
            <DayTile id="people" title={T.people} note={T.peopleNote} today={v.today.people} yesterday={v.yesterday?.people ?? null} total={v.total.people} totalNote={T.sumOfDays} />
            <DayTile id="visits" title={T.visits} note={T.visitsNote} today={v.today.visits} yesterday={v.yesterday?.visits ?? null} total={v.total.visits} />
          </>
        ) : (
          <Panel id="visits" title={T.visits} missing />
        )}
      </div>
      <p className="t2f-st-note t2f-st-since" data-testid="stats-since">
        {v?.since ? `${T.since} ${kyivTime(v.since)}. ${T.sumOfDaysNote}` : T.notStarted}
        {silent && v?.lastAt ? <b className="is-warn">{` ▲ ${T.edgeSilent} ${kyivTime(v.lastAt)}.`}</b> : null}
      </p>

      <div className="t2f-st-main">
        <ChartPanel snapshot={s} metric0={initialMetric} step0={initialStep} />
        <Countries visits={v} />
      </div>

      <div className="t2f-st-grid4">
        <Panel id="pass" title={T.pass} note={T.passNote} missing={s.pass === null}>
          {s.pass ? (
            <>
              <p className="t2f-st-big">{num(paid)} <span>{`${T.passSum} ${money(s.pass.bought.cents + s.pass.gifted.cents)}`}</span></p>
              <Rows
                rows={[
                  { label: T.passSelf, value: num(s.pass.bought.count), sub: plus(s.pass.bought.today) },
                  { label: T.passGift, value: num(s.pass.gifted.count), sub: plus(s.pass.gifted.today) },
                  { label: T.passRefund, value: num(s.pass.refunded.count), sub: s.pass.refunded.cents ? money(s.pass.refunded.cents) : undefined, quiet: true },
                  { label: `${T.passFree} (${T.passFreeNote})`, value: num(s.pass.freeStreamers + s.pass.freeAdmin), quiet: true },
                ]}
              />
            </>
          ) : null}
        </Panel>
        <Panel id="comments" title={T.comments} note={T.commentsNote} missing={s.comments === null}>
          {s.comments ? (
            <>
              <p className="t2f-st-big">{num(s.comments.total)}</p>
              <Rows rows={[{ label: 'Сьогодні', value: num(s.comments.today) }, { label: T.commentsHidden, value: num(s.comments.hidden), quiet: true }]} />
            </>
          ) : null}
        </Panel>
        <Panel id="accounts" title={T.accounts} note={T.accountsNote} missing={s.accounts === null}>
          {s.accounts ? (
            <>
              <p className="t2f-st-big">{num(s.accounts.total)}</p>
              <Rows rows={[{ label: 'Сьогодні', value: num(s.accounts.today) }]} />
            </>
          ) : null}
        </Panel>
        <Panel id="shares" title={T.shares} note={T.sharesNote} missing={s.shares === null}>
          {s.shares ? (
            <Rows
              rows={[
                { label: T.shareRoute, value: num(s.shares.route.total), sub: plus(s.shares.route.today) },
                { label: T.sharePassport, value: num(s.shares.passport.total), sub: plus(s.shares.passport.today) },
                { label: T.shareOther, value: num(s.shares.other.total), sub: plus(s.shares.other.today) },
                { label: `${T.shareLinks} (${T.total})`, value: num(s.shares.routeLinks.total), sub: plus(s.shares.routeLinks.today), quiet: true },
              ]}
            />
          ) : null}
        </Panel>
      </div>

      <div className="t2f-st-grid2">
        <Panel id="server" title={T.server} note={T.serverNote} missing={s.server === null}>
          {s.server ? (
            <>
              <p className="t2f-st-level" data-level={s.server.level}>
                <i aria-hidden="true">{LEVEL_TEXT[s.server.level].mark}</i> {LEVEL_TEXT[s.server.level].word}
                <span>{LEVEL_TEXT[s.server.level].note}</span>
              </p>
              <Meter label={T.cpu} value={s.server.cpu} level={levelOf(s.server.cpu, 0, 0)} text={s.server.cpu === null ? T.measuring : `${Math.round(s.server.cpu)} %`} />
              <Meter label={T.memory} value={s.server.memory} level={levelOf(null, s.server.memory, 0)} text={`${Math.round(s.server.memory)} %`} />
              <Meter label={T.disk} value={s.server.disk} level={levelOf(null, 0, s.server.disk)} text={`${Math.round(s.server.disk)} %`} />
            </>
          ) : null}
        </Panel>
        <Panel id="mail" title={T.mail} note={T.mailNote} missing={s.mail === null}>
          {s.mail ? (
            <>
              <p className="t2f-st-big">{num(s.mail.sent + s.mail.fallbackSent)}</p>
              <Meter label={T.mailMain} value={s.mail.ceiling ? (s.mail.sent / s.mail.ceiling) * 100 : 0} level={mailLevel(s.mail.sent, s.mail.ceiling)} text={`${num(s.mail.sent)} ${T.of} ${num(s.mail.ceiling)}`} />
              <Meter label={T.mailSpare} value={s.mail.fallbackCeiling ? (s.mail.fallbackSent / s.mail.fallbackCeiling) * 100 : 0} level={mailLevel(s.mail.fallbackSent, s.mail.fallbackCeiling)} text={`${num(s.mail.fallbackSent)} ${T.of} ${num(s.mail.fallbackCeiling)}`} />
              <Rows rows={[{ label: s.mail.totalSince ? `${T.mailTotal} (з ${kyivTime(s.mail.totalSince)})` : T.mailTotal, value: num(s.mail.total), quiet: true }]} />
            </>
          ) : null}
        </Panel>
      </div>
    </div>
  );
}
