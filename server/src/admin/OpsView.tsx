/**
 * «Моніторинг» view (SPEC-13b AC-37): pure props → markup, `data-testid` on every block and every alarm row. All texts
 * are in `messages.ts`. Open alarms of one kind are one row («… ×N, остання …») with «Підтвердити всі»; the hint
 * «Що робити» is folded. The other blocks are cards of metrics (small title, big value). Dates are Kyiv time.
 */
import type { ReactNode } from 'react';
import type { Overview } from '../ops/overviewSchema';
import { kyivAt, kyivTime, percent, usd } from './format';
import { ALARM_GROUP_TEXT as G, OPS_STATUS, OPS_TEXT as T, SITE_SWITCH_LABELS } from './messages';

export interface OpsViewProps {
  overview: Overview;
  message?: string;
  onAcknowledge?: (id: string) => void;
}

/** Toast switches and toast metrics stay in the data but are not shown: no toasts this season (2026-11-26). */
const HIDDEN_SWITCHES: ReadonlySet<string> = new Set(['toasts', 'toastTiers']);
const hiddenMetric = (key: string): boolean => key.startsWith('toasts.');

const status = (s: string): string => OPS_STATUS[s] ?? s;

const seconds = (n: number | null): string => (n === null ? T.noData : `${Math.round(n / 1000)} ${T.seconds}`);
const minutes = (n: number | null): string => (n === null ? T.noData : `${Math.round(n / 60_000)} ${T.minutes}`);
const bytes = (n: number | null): string => (n === null ? T.noData : `${(n / 1_048_576).toFixed(1)} MB`);
const yn = (v: boolean | null): string => (v === null ? T.noData : v ? T.yes : T.no);
const when = (v: string | number | null | undefined, empty: string = T.never): string => (v === null || v === undefined ? empty : kyivAt(v));

/** A panel; styled by its place (`.t2f-ops > section`, `.t2f-panels > section`), the class stays `ops-red` only (AC-23). */
function Block({ id, title, unavailable, red, children }: { id: string; title: string; unavailable: boolean; red?: boolean; wide?: boolean; children?: ReactNode }) {
  return (
    <section data-testid={`ops-${id}`} className={red ? 'ops-red' : undefined}>
      <h3>{title}</h3>
      {unavailable ? <p data-testid={`ops-${id}-error`}>{T.blockUnavailable}</p> : children}
    </section>
  );
}

/** One metric: small title, big value, optional note. */
function M({ title, value, note, testId }: { title: string; value: ReactNode; note?: ReactNode; testId?: string }) {
  return (
    <div className="t2f-metric" data-testid={testId}>
      <span className="t2f-metric__title">{title}</span>
      <span className="t2f-metric__value">{value}</span>
      {note ? <span className="t2f-metric__note">{note}</span> : null}
    </div>
  );
}

type AlarmItem = NonNullable<Overview['blocks']['alarms']>['items'][number];

/** Open alarms grouped by kind, newest group first. */
function groupAlarms(items: readonly AlarmItem[]): { first: AlarmItem; ids: string[]; lastAt: string }[] {
  const groups = new Map<string, { first: AlarmItem; ids: string[]; lastAt: string }>();
  for (const a of items) {
    const g = groups.get(a.kind);
    if (!g) groups.set(a.kind, { first: a, ids: [a.id], lastAt: a.raisedAt });
    else {
      g.ids.push(a.id);
      if (a.raisedAt > g.lastAt) g.lastAt = a.raisedAt;
    }
  }
  return [...groups.values()].sort((x, y) => (x.lastAt < y.lastAt ? 1 : -1));
}

export function OpsView({ overview, message, onAcknowledge }: OpsViewProps) {
  const b = overview.blocks;
  const spendValue = (r: { unit: string; amount: number | null; ceiling: number | null }): string => {
    const f = r.unit === 'usd' ? usd : (n: number | null | undefined) => (n === null || n === undefined ? '—' : String(Math.round(n)));
    return `${f(r.amount)} ${T.spendOf} ${f(r.ceiling)}`;
  };
  const spendNote = (row: { key: string; state: string; note?: string }): string => {
    if (row.state === 'no-provider') return T.noProvider;
    if (row.state === 'unknown') return T.unknown;
    return row.key === 'cloudflare' ? T.cloudflareFloor : (row.note ?? '');
  };
  const pending = b.pending?.rows.filter((r) => !hiddenMetric(r.metricKey)) ?? [];
  return (
    <div data-testid="ops-slice" className="t2f-ops">
      {message ? <p role="alert">{message}</p> : null}
      <Block id="alarms" title={T.blocks.alarms} unavailable={b.alarms === null} wide>
        {b.alarms && (
          <>
            {b.alarms.items.length === 0 ? <p className="t2f-muted">{T.alarmsEmpty}</p> : <p className="t2f-muted">{`${T.alarmsTotal}: ${b.alarms.total}`}</p>}
            <ul className="t2f-alarms">
              {groupAlarms(b.alarms.items).map(({ first, ids, lastAt }) => (
                <li key={first.kind} data-testid={`ops-alarm-${first.id}`} className="t2f-alarm">
                  <div className="t2f-alarm__main">
                    <span className="t2f-alarm__title">
                      {first.meaning ?? first.kind}
                      {ids.length > 1 ? <strong>{` ${G.times}${ids.length}`}</strong> : null}
                    </span>
                    <span className="t2f-muted">
                      {`${first.domainTitle ?? T.unknownDomain} · ${G.last} ${kyivTime(lastAt)} `}
                      <span className="t2f-code">{first.kind}</span>
                    </span>
                    {first.action ? (
                      <details className="t2f-more">
                        <summary>{G.whatToDo}</summary>
                        <p>{first.action}</p>
                      </details>
                    ) : null}
                  </div>
                  <button type="button" data-testid={`ops-ack-${first.id}`} onClick={() => ids.forEach((id) => onAcknowledge?.(id))}>
                    {ids.length > 1 ? G.ackAll : G.ackOne}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Block>
      <Block id="log-alarms" title={T.blocks.logAlarms} unavailable={b.logAlarms === null} wide>
        {b.logAlarms && (
          <>
            {b.logAlarms.groups.length === 0 ? <p className="t2f-muted">{T.logEmpty}</p> : null}
            <ul>
              {b.logAlarms.groups.map((g) => (
                <li key={g.kind} data-testid={`ops-log-group-${g.kind}`}>
                  {`${g.domainTitle ?? T.unknownDomain} ${G.times}${g.count} · ${G.last} ${kyivTime(g.lastAt)} `}
                  <span className="t2f-code">{g.kind}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Block>
      <div className="t2f-panels">
        <Block id="time" title={T.blocks.time} unavailable={b.time === null} red={b.time?.over === true}>
          {b.time && (
            <div className="t2f-metrics">
              <M
                title={T.skew}
                value={b.time.edgeSkewMs === null ? T.noData : `${b.time.edgeSkewMs} ${T.ms}`}
                note={`${T.threshold} ${b.time.thresholdMs} ${T.ms} · ${T.over}: ${yn(b.time.over)}${b.time.virtual ? ` · ${T.clockVirtual} ×${b.time.speed}` : ''}`}
              />
            </div>
          )}
        </Block>
        <Block id="scheduler" title={T.blocks.scheduler} unavailable={b.scheduler === null} red={b.scheduler?.over === true}>
          {b.scheduler && (
            <div className="t2f-metrics">
              <M title={T.lag} value={b.scheduler.lagMs === null ? '—' : seconds(b.scheduler.lagMs)} note={b.scheduler.lagMs === null ? T.lagUnknown : `${T.threshold} ${seconds(b.scheduler.lagThresholdMs)}`} />
              <M title={T.missed} value={b.scheduler.missed24h} />
              <M title={T.renewedAge} value={seconds(b.scheduler.renewedAgeMs)} note={`${T.epoch} ${b.scheduler.epoch}`} />
            </div>
          )}
        </Block>
        <Block id="catalog" title={T.blocks.catalog} unavailable={b.catalog === null}>
          {b.catalog && (
            <div className="t2f-metrics">
              <M title={T.season} value={b.catalog.seasonKey ?? T.noData} note={`${T.generatedAt}: ${when(b.catalog.generatedAt, T.noData)}`} />
              <M title={T.r2Ok} value={when(b.catalog.r2LastOkAt)} note={`${T.r2Failed}: ${when(b.catalog.r2LastFailedAt)}`} />
            </div>
          )}
        </Block>
        <Block id="site" title={T.blocks.site} unavailable={b.site === null} red={b.site?.outage === true}>
          {b.site && (
            <>
              <div className="t2f-metrics">
                <M title={T.version} value={b.site.version} />
                <M title={T.outage} value={yn(b.site.outage)} />
                <M title={T.paymentsPause} value={b.site.paymentsPause ?? T.no} />
              </div>
              <ul className="t2f-chips">
                {Object.entries(b.site.switches)
                  .filter(([k]) => !HIDDEN_SWITCHES.has(k))
                  .map(([k, v]) => (
                    <li key={k} className={`t2f-pill ${v ? 't2f-pill--on' : 't2f-pill--off'}`}>{`${SITE_SWITCH_LABELS[k] ?? k}: ${v ? T.on : T.off}`}</li>
                  ))}
              </ul>
            </>
          )}
        </Block>
        <Block id="live" title={T.blocks.live} unavailable={b.live === null}>
          {b.live && (
            <div className="t2f-metrics">
              <M title={T.sources} value={b.live.sources.total} note={`${T.sourcesDead}: ${b.live.sources.dead} · ${T.sourcesHidden}: ${b.live.sources.hidden} · ${T.version} ${b.live.version}`} />
              {b.live.quota.map((q) => (
                <M key={q.bucket} testId={`ops-quota-${q.bucket}`} title={`${T.quota} ${q.bucket}`} value={`${q.used} ${T.spendOf} ${q.perDay}`} note={percent(q.percent)} />
              ))}
            </div>
          )}
        </Block>
        <Block id="moderation" title={T.blocks.moderation} unavailable={b.moderation === null}>
          {b.moderation && (
            <>
              <div className="t2f-metrics">
                <M
                  title={T.nightSpend}
                  value={b.moderation.night ? `${usd(b.moderation.night.usd)} ${T.spendOf} ${usd(b.moderation.night.ceilingUsd)}` : T.noData}
                  note={b.moderation.night ? percent(b.moderation.night.percent) : undefined}
                />
                <M
                  title={T.monthSpend}
                  value={b.moderation.month ? `${usd(b.moderation.month.usd)} ${T.spendOf} ${usd(b.moderation.month.ceilingUsd)}` : T.noData}
                  note={b.moderation.month ? percent(b.moderation.month.percent) : undefined}
                />
                {b.moderation.chat !== undefined ? (
                  <M
                    title={T.chatQueue}
                    value={b.moderation.chat === null ? T.noData : b.moderation.chat.moderationQueue}
                    note={
                      b.moderation.chat === null
                        ? undefined
                        : `${T.chatHeld}: ${b.moderation.chat.held}${b.moderation.chat.oldestHeldAgeMs === null ? '' : ` (${T.chatOldest} ${Math.round(b.moderation.chat.oldestHeldAgeMs / 1000)} ${T.seconds})`}`
                    }
                  />
                ) : null}
              </div>
              <ul className="t2f-chips">
                {b.moderation.tasks.map((t) => (
                  <li key={t.task} className="t2f-pill t2f-pill--off">{`${T.tasks} ${t.task}: ${status(t.state)}${t.reason ? ` (${t.reason})` : ''}`}</li>
                ))}
                {b.moderation.providers.map((p) => (
                  <li key={`${p.provider}-${p.task}`} className="t2f-pill t2f-pill--off">{`${p.provider}/${p.task}: ${status(p.status)}`}</li>
                ))}
              </ul>
            </>
          )}
        </Block>
        <Block id="backups" title={T.blocks.backups} unavailable={b.backups === null}>
          {b.backups && (
            <div className="t2f-metrics">
              <M
                testId="ops-backup-last"
                title={T.lastBackup}
                value={b.backups.last ? when(b.backups.last.at) : T.never}
                note={
                  b.backups.last
                    ? `${b.backups.last.kind} · ${b.backups.last.result === 'ok' ? T.ok : `${T.failed}${b.backups.last.stage ? ` (${T.stage} ${b.backups.last.stage})` : ''}`}`
                    : undefined
                }
              />
              <M
                testId="ops-backup-last-ok"
                title={T.lastOkBackup}
                value={b.backups.lastOk ? when(b.backups.lastOk.at) : T.never}
                note={b.backups.lastOk ? `${bytes(b.backups.lastOk.size)} · ${T.age} ${minutes(b.backups.lastOk.ageMs)}` : undefined}
              />
              <M
                testId="ops-backup-restore"
                title={T.lastRestore}
                value={b.backups.lastRestore ? when(b.backups.lastRestore.at) : T.notMeasured}
                note={
                  b.backups.lastRestore
                    ? `${b.backups.lastRestore.result === 'ok' ? T.ok : T.failed} · ${T.duration} ${seconds(b.backups.lastRestore.durationMs)} · ${T.loss} ${minutes(b.backups.lastRestore.lossWindowMs)}`
                    : undefined
                }
              />
            </div>
          )}
        </Block>
        <Block id="telegram" title={T.blocks.telegram} unavailable={b.telegram === null} red={b.telegram?.red === true}>
          {b.telegram && (
            <div className="t2f-metrics">
              <M
                title={b.telegram.status === 'configured' ? T.configured : T.notConfigured}
                value={when(b.telegram.lastDeliveredAt)}
                note={`${T.lastHeartbeat} · ${b.telegram.inWindow ? T.inWindow : T.outOfWindow}${b.telegram.silentForMs !== null ? ` · ${T.silentFor}: ${minutes(b.telegram.silentForMs)}` : ''}`}
              />
            </div>
          )}
        </Block>
        <Block id="realtime" title={T.blocks.realtime} unavailable={b.realtime === null} red={b.realtime?.state === 'down'}>
          {b.realtime && (
            <div className="t2f-metrics">
              <M
                testId="ops-realtime-check"
                title={b.realtime.state === 'unknown' ? T.realtimeUnknown : b.realtime.state === 'ok' ? T.realtimeOk : T.realtimeDown}
                value={when(b.realtime.lastCheckAt)}
                note={[
                  T.realtimeLastCheck,
                  b.realtime.state === 'down' ? `${T.realtimeFailStreak}: ${b.realtime.failStreak}` : '',
                  b.realtime.downSince && b.realtime.state === 'down' ? `${T.realtimeDownSince} ${when(b.realtime.downSince)}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              />
            </div>
          )}
        </Block>
        <Block id="edge" title={T.blocks.edge} unavailable={b.edge === null} red={b.edge?.state === 'fail' && b.edge.failStreak >= 3}>
          {b.edge && (
            <div className="t2f-metrics">
              <M
                testId="ops-edge-origin-check"
                title={b.edge.state === 'no-data' ? T.edgeNoData : b.edge.state === 'ok' ? T.edgeOk : T.edgeFail}
                value={when(b.edge.checkedAt)}
                note={[
                  T.edgeLastCheck,
                  b.edge.state === 'no-data' ? '' : b.edge.state === 'ok' ? `${T.edgeOkStreak}: ${b.edge.okStreak}` : `${T.edgeFailStreak}: ${b.edge.failStreak}`,
                  b.edge.status !== null && b.edge.state === 'fail' ? `HTTP ${b.edge.status}` : (b.edge.reason ?? ''),
                  b.edge.downSince && b.edge.state !== 'no-data' ? `${T.edgeDownSince} ${when(b.edge.downSince)}` : '',
                  b.edge.paged ? T.edgePaged : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              />
            </div>
          )}
        </Block>
        <Block id="spend" title={T.blocks.spend} unavailable={b.spend === null}>
          {b.spend && (
            <div className="t2f-metrics">
              {b.spend.rows.map((r) => (
                <M
                  key={r.key}
                  testId={`ops-spend-${r.key}`}
                  title={r.title}
                  value={r.percent === null ? T.noData : spendValue(r)}
                  note={[r.percent === null ? '' : `(${percent(r.percent)})`, spendNote(r)].filter(Boolean).join(' · ')}
                />
              ))}
            </div>
          )}
        </Block>
      </div>
      <Block id="pending" title={T.blocks.pending} unavailable={b.pending === null} wide>
        {b.pending && (
          <ul>
            {pending.map((r) => (
              <li key={r.metricKey} data-testid={`ops-pending-${r.metricKey}`}>
                {`${r.domainTitle} · ${r.title}: ${T.noData} `}
                <span className="t2f-code">{`${T.pendingWave} ${r.ownerWave}`}</span>
              </li>
            ))}
          </ul>
        )}
      </Block>
    </div>
  );
}
