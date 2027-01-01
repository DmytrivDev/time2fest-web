'use client';
/** «Опитування»: totals of the survey, the table of answers and the same table as a file (owner decision 2027-01-01). */
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { SURVEY_RATINGS } from '@time2fest/contracts';
import type { SurveyRow } from '../survey/store';
import { callApi } from './api';
import { bought, CAMPAIGN_TEXT, GROUP_TEXT, MISSING_TEXT, RATING_TEXT, REASON_TEXT, stampsText, surveyCsv, totalsOf, whoText, worthText } from './surveyText';

interface Answer {
  rows: SurveyRow[];
  sent: Record<string, number>;
}
const CELL: CSSProperties = { padding: '8px 10px', textAlign: 'left', verticalAlign: 'top', borderBottom: '1px solid var(--theme-elevation-150)' };
const WIDE: CSSProperties = { ...CELL, minWidth: 220, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' };
const ROW: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 24 };

function download(rows: readonly SurveyRow[]) {
  const url = URL.createObjectURL(new Blob([surveyCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'time2fest-survey.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

type Filter = 'all' | 'pass' | 'free';

export function SurveySlice() {
  const [data, setData] = useState<Answer | null>(null);
  const [failed, setFailed] = useState(false);
  const [group, setGroup] = useState<Filter>('all');
  const load = useCallback(async () => {
    const res = await callApi('GET', '/survey').catch(() => null);
    const body = res?.body as { ok?: boolean; value?: Answer } | null | undefined;
    if (res?.status === 200 && body?.ok && body.value) {
      setData(body.value);
      setFailed(false);
    } else setFailed(true);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (!data) return <p data-testid="survey-slice-state">{failed ? 'Не вдалося прочитати відповіді. Онови сторінку.' : 'Читаю відповіді…'}</p>;
  const rows = group === 'all' ? data.rows : data.rows.filter((r) => bought(r) === (group === 'pass'));
  const t = totalsOf(rows);
  return (
    <div data-testid="survey-slice" style={{ display: 'grid', gap: 20 }}>
      <p>
        Відповіли: <b>{data.rows.length}</b>, з них анонімно: <b>{data.rows.filter((r) => r.anonymous).length}</b>
        {Object.entries(CAMPAIGN_TEXT).map(([id, label]) => ` · ${label}: ${data.sent[id] ?? 0}`)}
      </p>
      <div style={{ ...ROW, gap: 12, alignItems: 'center' }}>
        <label>
          Група:{' '}
          <select value={group} onChange={(e) => setGroup(e.target.value as Filter)}>
            <option value="all">Усі</option>
            <option value="pass">{GROUP_TEXT.pass}</option>
            <option value="free">{GROUP_TEXT.free}</option>
          </select>
        </label>
        <button type="button" onClick={() => void load()}>
          Оновити
        </button>
        <button type="button" disabled={rows.length === 0} onClick={() => download(rows)}>
          Завантажити таблицю
        </button>
        {failed ? <span>Оновити не вдалося, це попередні дані.</span> : null}
      </div>
      {rows.length === 0 ? (
        <p>Відповідей ще немає.</p>
      ) : (
        <>
          <div style={ROW}>
            <div>
              <h4>Середні оцінки</h4>
              {t.ratings.map((r) => (
                <div key={r.key}>
                  {RATING_TEXT[r.key]}: <b>{r.average ?? '-'}</b> ({r.votes})
                </div>
              ))}
            </div>
            <div>
              <h4>Чого не вистачило</h4>
              {t.missing.map((r) => (
                <div key={r.key}>
                  {MISSING_TEXT[r.key]}: <b>{r.n}</b>
                </div>
              ))}
            </div>
            <div>
              <h4>Чому недовго</h4>
              {t.reasons.map((r) => (
                <div key={r.key}>
                  {REASON_TEXT[r.key]}: <b>{r.n}</b>
                </div>
              ))}
            </div>
            <div>
              <h4>Пас вартий грошей</h4>
              <div>
                Так: <b>{t.worth.yes}</b>
              </div>
              <div>
                Ні: <b>{t.worth.no}</b>
              </div>
            </div>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ borderCollapse: 'collapse', width: '100%' }}>
              <thead>
                <tr>
                  {['Хто', 'Штампів', 'Група', ...SURVEY_RATINGS.map((k) => RATING_TEXT[k]), 'Чого не вистачило', 'Чому недовго', 'Пас', 'Побажання', 'Коли'].map((h) => (
                    <th key={h} style={CELL}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.email ?? ''}${r.at}${i}`}>
                    <td style={CELL}>
                      <b>{whoText(r)}</b>
                      <br />
                      {r.anonymous ? '' : (r.email ?? 'акаунт видалено')}
                    </td>
                    <td style={CELL}>{stampsText(r.stamps)}</td>
                    <td style={CELL}>{GROUP_TEXT[r.group]}</td>
                    {SURVEY_RATINGS.map((k) => (
                      <td key={k} style={CELL}>
                        {r.answers.ratings[k] ?? ''}
                      </td>
                    ))}
                    <td style={WIDE}>{[...r.answers.missing.map((k) => MISSING_TEXT[k]), r.answers.missingOther].filter(Boolean).join('\n')}</td>
                    <td style={WIDE}>{r.answers.reasons.map((k) => REASON_TEXT[k]).join('\n')}</td>
                    <td style={CELL}>{worthText(r.answers.passWorth)}</td>
                    <td style={WIDE}>{r.answers.wish}</td>
                    <td style={CELL}>{r.anonymous ? new Date(r.at).toLocaleDateString('uk-UA', { timeZone: 'UTC' }) : new Date(r.at).toLocaleString('uk-UA')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
