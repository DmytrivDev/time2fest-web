'use client';

/**
 * Опитування «Допоможи зробити Time2Fest кращим» `/survey/` (рішення власника 2027-01-01, макет
 * `docs/site/opytuvannya-2027-01-01/`). Запитання залежать від групи: хто купив пас, хто зазирнув ненадовго, решта. Без входу відповідь
 * анонімна; з акаунта - за галочкою, інакше прив'язана до нього й замінює попередню.
 */
import NextLink from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  isSurveyEmpty,
  parseSurveyHash,
  SURVEY_MISSING,
  SURVEY_OTHER_MAX,
  SURVEY_RATINGS,
  SURVEY_REASONS,
  SURVEY_TEXT_MAX,
  type SurveyAnswers,
  type SurveyView,
} from '@time2fest/contracts';
import { cn } from '@/components/primitives/cn';
import { openSurvey, sendSurvey } from '@/lib/api/hooks/survey';
import { useSitePath } from '@/lib/auth/paths';
import { surveyFrom } from '@/lib/survey/link';
import an from './anonymous.module.css';
import s from './survey.module.css';

const SCALE = [1, 2, 3, 4, 5] as const;
const EMPTY: SurveyAnswers = { ratings: {}, missing: [], missingOther: '', reasons: [], passWorth: null, wish: '' };

type State = 'loading' | 'closed' | 'failed' | 'sent' | SurveyView;

async function load(): Promise<State> {
  const r = await openSurvey(surveyFrom());
  if (r.ok) return r.value;
  return r.error.code === 'conflict' ? 'closed' : 'failed';
}

const toggled = <T,>(list: readonly T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/** Радіо, яке можна зняти повторним натиском: запитання не обов'язкові. */
function Choice({ name, checked, onPick, className, children }: { name: string; checked: boolean; onPick: (on: boolean) => void; className?: string; children: ReactNode }) {
  return (
    <label className={className}>
      <input type="radio" name={name} className={s.input} checked={checked} onChange={() => onPick(true)} onClick={() => checked && onPick(false)} />
      <span>{children}</span>
    </label>
  );
}

function Chips<T extends string>({ values, chosen, label, onToggle }: { values: readonly T[]; chosen: readonly T[]; label: (v: T) => string; onToggle: (v: T) => void }) {
  return (
    <div className={s.chips}>
      {values.map((v) => (
        <label key={v} className={s.chip}>
          <input type="checkbox" className={s.input} checked={chosen.includes(v)} onChange={() => onToggle(v)} />
          <span>{label(v)}</span>
        </label>
      ))}
    </div>
  );
}

export function SurveyPage() {
  const t = useTranslations('survey');
  const locale = useLocale();
  const path = useSitePath();
  const [state, setState] = useState<State>('loading');
  const [a, setA] = useState<SurveyAnswers>(EMPTY);
  const [anonymous, setAnonymous] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<'empty' | 'failed' | 'limited' | null>(null);
  const done = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    const show = () => void load().then((next) => live && setState(next));
    show();
    const again = () => parseSurveyHash(window.location.hash) && show();
    window.addEventListener('hashchange', again);
    return () => {
      live = false;
      window.removeEventListener('hashchange', again);
    };
  }, []);

  useEffect(() => {
    if (state !== 'sent') return;
    window.scrollTo({ top: 0 });
    done.current?.focus({ preventScroll: true });
  }, [state]);

  const patch = (p: Partial<SurveyAnswers>) => {
    setA((was) => ({ ...was, ...p }));
    setProblem(null);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (isSurveyEmpty(a)) return setProblem('empty');
    setBusy(true);
    setProblem(null);
    const r = await sendSurvey(surveyFrom(), anonymous, locale, a);
    setBusy(false);
    if (r.ok) setState('sent');
    else if (r.error.code === 'conflict') setState('closed');
    else setProblem(r.error.code === 'rate_limited' ? 'limited' : 'failed');
  }

  if (typeof state === 'string') {
    const known = state === 'loading' ? null : state;
    return (
      <main id="content" tabIndex={-1} className={cn(s.main, 'focus:outline-none')} data-page="S-SURVEY" data-state={state}>
        <h1 ref={done} tabIndex={-1} className={cn(s.h1, 'focus:outline-none')}>
          {known ? t(`${known}.title`) : t('title')}
        </h1>
        <p className={s.lead} role={known ? 'status' : undefined}>
          {known ? t(`${known}.text`) : t('loading')}
        </p>
        {state === 'failed' ? (
          <button type="button" className={cn('t2f-focus t2f-press', s.btn, s.small)} onClick={() => {
              setState('loading');
              void load().then(setState);
            }}>
            {t('retry')}
          </button>
        ) : known ? (
          <NextLink href={path('home')} className={cn('t2f-focus t2f-press', s.btn, s.small)}>
            {t('home')}
          </NextLink>
        ) : null}
      </main>
    );
  }

  return (
    <main id="content" tabIndex={-1} className={cn(s.main, 'focus:outline-none')} data-page="S-SURVEY" data-state="form" data-group={state.group}>
      <p className={s.eyebrow}>{t('eyebrow')}</p>
      <h1 className={s.h1}>{t('title')}</h1>
      <p className={s.lead}>{t(`lead.${state.group}`)}</p>
      {state.account ? null : <p className={s.again}>{t('anonymous.guest')}</p>}
      {state.answered ? <p className={s.again}>{t('answered')}</p> : null}
      <form onSubmit={submit} noValidate>
        {state.group === 'quiet' ? (
          <fieldset className={s.sec}>
            <legend className={s.h2}>{t('reasons.title')}</legend>
            <p className={s.hint}>{t('several')}</p>
            <Chips values={SURVEY_REASONS} chosen={a.reasons} label={(v) => t(`reasons.${v}`)} onToggle={(v) => patch({ reasons: toggled(a.reasons, v) })} />
          </fieldset>
        ) : null}
        <section className={s.sec}>
          <h2 className={s.h2}>{t('ratings.title')}</h2>
          <p className={s.hint}>{t('ratings.hint')}</p>
          {SURVEY_RATINGS.map((k) => (
            <fieldset key={k} className={s.rate}>
              <legend className={s.rateName}>{t(`ratings.${k}`)}</legend>
              <div className={s.scale}>
                {SCALE.map((n) => (
                  <Choice
                    key={n}
                    name={`rate-${k}`}
                    className={s.num}
                    checked={a.ratings[k] === n}
                    onPick={(on) => {
                      const ratings = { ...a.ratings };
                      if (on) ratings[k] = n;
                      else delete ratings[k];
                      patch({ ratings });
                    }}
                  >
                    {n}
                  </Choice>
                ))}
              </div>
            </fieldset>
          ))}
        </section>
        <fieldset className={s.sec}>
          <legend className={s.h2}>{t('missing.title')}</legend>
          <p className={s.hint}>{t('several')}</p>
          <Chips
            values={SURVEY_MISSING}
            chosen={a.missing}
            label={(v) => t(`missing.${v}`)}
            // «Усього вистачило» не поєднується з рештою.
            onToggle={(v) => patch({ missing: v === 'nothing' ? toggled(a.missing, v).filter((x) => x === 'nothing') : toggled(a.missing, v).filter((x) => x !== 'nothing') })}
          />
          <input
            type="text"
            className={cn('t2f-focus', s.field)}
            aria-label={t('missing.other')}
            placeholder={t('missing.other')}
            maxLength={SURVEY_OTHER_MAX}
            value={a.missingOther}
            onChange={(e) => patch({ missingOther: e.target.value })}
          />
        </fieldset>
        {state.group === 'pass' ? (
          <fieldset className={s.sec}>
            <legend className={cn(s.h2, s.gap)}>{t('worth.title')}</legend>
            <div className={s.worth}>
              {([true, false] as const).map((v) => (
                <Choice key={String(v)} name="worth" className={s.card} checked={a.passWorth === v} onPick={(on) => patch({ passWorth: on ? v : null })}>
                  {t(v ? 'worth.yes' : 'worth.no')}
                </Choice>
              ))}
            </div>
          </fieldset>
        ) : null}
        <section className={s.sec}>
          <h2 className={s.h2} id="survey-wish">
            {t('wish.title')}
          </h2>
          <p className={s.hint}>{t('wish.hint')}</p>
          <textarea
            className={cn('t2f-focus', s.field, s.area)}
            aria-labelledby="survey-wish"
            placeholder={t('wish.placeholder')}
            maxLength={SURVEY_TEXT_MAX}
            rows={5}
            value={a.wish}
            onChange={(e) => patch({ wish: e.target.value })}
          />
        </section>
        {state.account ? (
          <label className={an.anon}>
            <input type="checkbox" className={s.input} checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
            <span className={an.box} aria-hidden="true" />
            <span>{t('anonymous.check')}</span>
          </label>
        ) : null}
        <button type="submit" className={cn('t2f-focus t2f-press', s.btn)} aria-disabled={busy} data-action="survey-send">
          {busy ? t('sending') : t('send')}
        </button>
        <p className={s.problem} role="alert">
          {problem ? t(`problem.${problem}`) : ''}
        </p>
        {state.account ? <p className={s.note}>{t(anonymous ? 'anonymous.note' : 'note')}</p> : null}
      </form>
    </main>
  );
}
