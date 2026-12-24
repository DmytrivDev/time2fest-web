'use client';

/** Розділ «Налаштування» кабінету: формат часу, «Мій пояс», мова, перемикачі паспорта, підказок, тиші, руху. */

import { IS_DEMO_BUILD } from '@/lib/env';
import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { useMemo, useState } from 'react';
import { usePrefestData } from '@/components/prefest/PrefestContext';
import { trackLanguageSwitch } from '@/lib/analytics/track';
import { cn } from '@/components/primitives/cn';
import { MENU_LANGUAGES } from '@/components/shell/Menu';
import { isLocale } from '@/i18n/locales';
import { getData } from '@/lib/data/load';
import { rememberLocale } from '@/lib/i18n/langMemory';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { switchTarget } from '@/lib/i18n/switchTarget';
import { saveDeviceSettings, type DeviceSettingsPatch } from '@/lib/prelaunch/accountSettings';
import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';
import { useAccountStore } from '@/stores/account';
import { useGuestStore } from '@/stores/guest';
import { Row, SaveLine, Seg, Toggle } from './AccountParts';
import { autoHomeIso, countryZones } from './countryZones';
import { useSave } from './useSave';
import { ZonePicker } from './ZonePicker';
import s from './account.module.css';

/**
 * `chatPassport` — перемикачі чату й паспорта (показ паспорта, шлях у чаті, підказки паспорта, тихий режим). На
 * передстартовому сайті чату й паспорта немає — рядків теж (типово: повний сайт — є, передстарт — немає).
 */
export function AccountSettings({ hasPass, chatPassport = !IS_PRELAUNCH_BUILD }: { hasPass: boolean; chatPassport?: boolean }) {
  const t = useTranslations('account.settings');
  const sv = useTranslations('account.save');
  const acc = useAccountStore();
  const save = useSave();
  // Кожне налаштування профілю — одразу на пристрої (його читає вся сторінка, і воно має пережити перезавантаження), потім
  // на сервер; відмова — назад і «Не вдалося зберегти». У `http` адаптер профілю стор кабінету не чіпає: без цього
  // перемикачі лишались на місці (`lib/prelaunch/accountSettings`).
  const setting = (patch: DeviceSettingsPatch) => void saveDeviceSettings(patch, save.run);
  // Мова (SPEC-25) - це збірка: вибір веде на цей самий розділ кабінету іншою мовою й запам’ятовується, як у меню. Демо - лише стор.
  const guestLocale = useGuestStore((g) => g.locale);
  const pathname = usePathname() ?? '/';
  const locale: string = IS_DEMO_BUILD ? guestLocale : SITE_LOCALE;
  const languages = MENU_LANGUAGES;
  const setLanguage = (v: string) => {
    useGuestStore.setState({ locale: v as typeof guestLocale });
    if (IS_DEMO_BUILD || !isLocale(v) || v === SITE_LOCALE) return;
    trackLanguageSwitch(v, 'account-settings', SITE_LOCALE);
    rememberLocale(v);
    window.location.assign(switchTarget(v, pathname, window.location.search, '#settings'));
  };
  const motion = useGuestStore((g) => g.reducedMotion);
  const setMotion = useGuestStore((g) => g.setReducedMotion);
  const [zoneOpen, setZoneOpen] = useState(false);
  const autoIso = useMemo(() => autoHomeIso(), []);
  const iso = acc.homeCountry ?? autoIso;
  // Назви країни й міста — мовою сторінки (мовне дерево), інакше — українською.
  const data = usePrefestData() ?? getData();
  const zones = countryZones(iso, data);
  const zone = zones.find((z) => z.id === acc.homeZoneId) ?? zones[0];
  const place = `${data.countriesByIso.get(iso)?.name.uk ?? iso}${zone ? ` · ${zone.label} · ${zone.city}` : ''}`;

  return (
    <section id="settings" aria-labelledby="settings-h" className={s.card}>
      <h2 id="settings-h" className={s.h2}>
        {t('title')}
      </h2>
      <p className={s.lead}>{t('lead')}</p>
      <div className={s.rows}>
        <Row title={t('timeFormat')} hint={t('timeFormatHint')}>
          <Seg
            label={t('timeFormat')}
            value={acc.hour12 ? 'h12' : 'h24'}
            options={[
              { value: 'h24', label: t('h24') },
              { value: 'h12', label: t('h12') },
            ]}
            onChange={(v) => setting({ hour12: v === 'h12' })}
          />
        </Row>
        <Row title={t('zone')} hint={acc.homeCountry ? t('zoneChosen', { place }) : t('zoneAuto', { place })}>
          {zoneOpen ? null : (
            <button type="button" onClick={() => setZoneOpen(true)} className={cn('t2f-focus', s.link)}>
              {t('change')}
            </button>
          )}
        </Row>
        <div className="t2f-reveal" data-open={zoneOpen}>
          <div className="t2f-reveal-inner">{zoneOpen ? <ZonePicker onDone={() => setZoneOpen(false)} onSave={setting} /> : null}</div>
        </div>
        {/* Демо — лише англійською, без вибору мови (2026-12-07). */}
        {IS_DEMO_BUILD ? null : (
          <Row title={t('language')} hint={t('languageHint')}>
            <Seg
              label={t('language')}
              value={locale}
              options={languages.map((l) => ({ value: l.code, label: l.name, lang: l.code }))}
              onChange={setLanguage}
            />
          </Row>
        )}
        {chatPassport ? (
          <>
            <Toggle label={t('showPassport')} hint={t('showPassportHint')} checked={acc.showPassport} onChange={(v) => setting({ showPassport: v })} />
            <Toggle label={t('showPath')} hint={t('showPathHint')} checked={hasPass && acc.showPath} disabled={!hasPass} onChange={(v) => setting({ showPath: v })} />
            <Toggle label={t('hints')} hint={t('hintsHint')} checked={acc.passportHints} onChange={(v) => setting({ passportHints: v })} />
            <Toggle label={t('quiet')} hint={t('quietHint')} checked={hasPass && acc.quietDefault} disabled={!hasPass} onChange={(v) => setting({ quietDefault: v })} />
          </>
        ) : null}
        <Toggle label={t('motion')} hint={t('motionHint')} checked={motion} onChange={setMotion} />
      </div>
      <SaveLine state={save.state} failed={sv('settingFailed')} />
    </section>
  );
}
