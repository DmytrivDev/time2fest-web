'use client';

/** Вибір країни й поясу «Мій пояс» у налаштуваннях кабінету: пошук країни, радіо поясів, «Готово», «Визначати автоматично». */

import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { cn } from '@/components/primitives/cn';
import { usePrefestData } from '@/components/prefest/PrefestContext';
import { Flag } from '@/components/primitives/Flag';
import { Icon } from '@/components/primitives/Icon';
import { getData } from '@/lib/data/load';
import type { DeviceSettingsPatch } from '@/lib/prelaunch/accountSettings';
import { useAccountStore } from '@/stores/account';
import { autoHomeIso, countryZones, searchKey } from './countryZones';
import s from './account.module.css';

/**
 * `onSave` — запис вибору (кабінет: одразу на пристрої, потім на сервері, відмова — назад). Країна й пояс — завжди одним
 * записом: показана країна — та, що на пристрої (після відмови сервера повертається й вона).
 */
export function ZonePicker({ onDone, onSave }: { onDone(): void; onSave(patch: DeviceSettingsPatch): void }) {
  const t = useTranslations('account.settings');
  const acc = useAccountStore();
  const autoIso = useMemo(() => autoHomeIso(), []);
  const iso = acc.homeCountry ?? autoIso;
  const [query, setQuery] = useState('');
  const [picking, setPicking] = useState(false);
  // Назви країн і міст — мовою сторінки (у мовному дереві каталог перекладено, `name.uk` там — назва цією мовою).
  const data = usePrefestData() ?? getData();
  const locale = useLocale();
  const country = data.countriesByIso.get(iso);
  const zones = countryZones(iso, data);
  // Порожній пошук — увесь список (поточна країна першою), а не порожнє поле без підказок (перевірка дошок 2026-11-14).
  const all = useMemo(() => [...data.countries].sort((a, b) => a.name.uk.localeCompare(b.name.uk, locale)), [data, locale]);
  const q = searchKey(query);
  const found = q
    ? data.countries.filter((x) => searchKey(x.name.uk).includes(q)).slice(0, 8)
    : [...all.filter((x) => x.iso === iso), ...all.filter((x) => x.iso !== iso)];
  const zoneId = acc.homeCountry === iso && acc.homeZoneId ? acc.homeZoneId : zones[0]?.id;

  return (
    <div className={s.picker} data-block="zone-picker">
      <div className={s.label}>{t('country')}</div>
      {picking ? (
        <div className={s.search}>
          <input
            ref={(el) => el?.focus()}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setPicking(false);
                setQuery('');
              }
            }}
            placeholder={t('countrySearch')}
            aria-label={t('countrySearch')}
            className="t2f-nk-input"
          />
          {found.length ? (
            <ul className={cn(s.options, !q && s.optionsAll)} data-list={q ? 'found' : 'all'}>
              {found.map((x) => (
                <li key={x.iso}>
                  <button
                    type="button"
                    onClick={() => {
                      setPicking(false);
                      setQuery('');
                      const z = countryZones(x.iso, data);
                      onSave({ homeCountry: x.iso, homeZoneId: z[0]?.id ?? null });
                    }}
                    className={cn('t2f-focus t2f-transition', s.option)}
                  >
                    <Flag code={x.flagCode} size="sm" decorative />
                    {x.name.uk}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <button type="button" onClick={() => setPicking(true)} className={cn('t2f-focus t2f-transition', s.countryBtn)}>
          {country ? <Flag code={country.flagCode} size="sm" decorative /> : null}
          <span className={s.countryName}>{country?.name.uk ?? iso}</span>
          <Icon name="chevron-down" size={16} className={s.chev} />
        </button>
      )}
      {zones.length > 1 ? (
        <>
          <div className={s.label} style={{ marginTop: '0.875rem' }}>
            {t('zonePick', { count: zones.length })}
          </div>
          <div role="radiogroup" aria-label={t('zone')} className={s.zones}>
            {zones.map((z) => (
              <button
                key={z.id}
                type="button"
                role="radio"
                aria-checked={z.id === zoneId}
                onClick={() => onSave({ homeCountry: iso, homeZoneId: z.id })}
                className={cn('t2f-focus t2f-transition', s.zone)}
              >
                <span className={s.zoneUtc}>{z.label}</span>
                <span className={s.zoneCity}>{z.city}</span>
                {z.id === zoneId ? <Icon name="check" size={16} className={s.zoneCheck} /> : null}
              </button>
            ))}
          </div>
        </>
      ) : zones[0] ? (
        <p className={s.hint}>{t.rich('zoneOne', { zone: `${zones[0].label} · ${zones[0].city}`, b: (x) => <b>{x}</b> })}</p>
      ) : null}
      <div className={s.inlineActs}>
        <button type="button" onClick={onDone} className={cn('t2f-focus t2f-transition', s.btn, s.line)}>
          {t('done')}
        </button>
        <button
          type="button"
          onClick={() => onSave({ homeCountry: null, homeZoneId: null })}
          className={cn('t2f-focus', s.link)}
        >
          <Icon name="map" size={16} />
          {t('auto')}
        </button>
      </div>
    </div>
  );
}
