'use client';

/**
 * Блоки головної - один порядок на обидва статуси (рішення власника 2026-12-24): розклад, «Що таке Time2Fest», «Коли Новий
 * рік прийде до тебе?», мапа, одразу під нею пас, тоді ігри, «Пройдися святом» (власник 28.12.2026), «Як зустрічають
 * Новий рік у світі», «Коротко про головне».
 * До свята над ними перший екран з відліком, на свято - ефір. На свято лишаються мапа, пас, ігри, «Пройдися святом» і питання:
 * розклад уже є в «Зараз і далі», решта - лише до свята. `map` - мапа статусу; `games` - блок ігор, намальований на сервері;
 * `frame` - чим обгорнути блок (на свято).
 */
import { PASS_AFTER, PASS_PROMOTED } from '@/lib/pass/sale';
import { Fragment, type ReactNode } from 'react';
import { NightWalk } from '@/components/prefest/NightWalk';
import { PassBlock } from '@/components/prefest/PassBlock';
import { PassJourney } from '@/components/pass/PassJourney';
import { PrefestFaq } from '@/components/prefest/PrefestFaq';
import type { RailScenes } from '@/lib/scene/railSceneKey';
import { PREFEST } from '@/lib/site/status';

/* eslint-disable @typescript-eslint/no-require-imports -- блоки лише до свята: на свято їхній код не йде в пакет */
const Before = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('./HomeSections.prefest') as typeof import('./HomeSections.prefest')) : null;
/* eslint-enable @typescript-eslint/no-require-imports */

const ORDER = ['journey', 'schedule', 'what', 'mine', 'map', 'pass', 'games', 'night', 'countries', 'faq'] as const;
export type HomeSection = (typeof ORDER)[number];
const ONLY_BEFORE: ReadonlySet<HomeSection> = new Set(['schedule', 'what', 'mine', 'countries']);

/** Блоки головної в цьому статусі; продаж закрито - без блока паса (власник 2027-01-01). */
export const HOME_SECTIONS: readonly HomeSection[] = ORDER.filter((name) => (PREFEST || !ONLY_BEFORE.has(name)) && (PASS_PROMOTED || name !== 'pass') && (name !== 'journey' || (PASS_AFTER && !PREFEST)));

export function HomeSections({ map, games, railScenes, frame = (_, block) => block }: { map: ReactNode; games: ReactNode; railScenes?: RailScenes | undefined; frame?: (name: HomeSection, block: ReactNode) => ReactNode }) {
  const blocks: Record<HomeSection, ReactNode> = {
    // «Ми разом зустріли 2027 рік» - одразу під першим екраном, після свята (власник 2027-01-01).
    journey: <PassJourney />,
    schedule: Before ? <Before.Schedule scenes={railScenes} /> : null,
    // Ролик - одразу під розкладом, якомога вище (рішення власника 2026-12-07).
    what: Before ? <Before.WhatIs /> : null,
    mine: Before ? <Before.MyMidnight /> : null,
    map,
    pass: <PassBlock />,
    games,
    night: <NightWalk />,
    countries: Before ? <Before.CountryCards /> : null,
    faq: <PrefestFaq />,
  };
  return HOME_SECTIONS.map((name) => <Fragment key={name}>{frame(name, blocks[name])}</Fragment>);
}
