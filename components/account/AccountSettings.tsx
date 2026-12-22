'use client';

/** Розділ «Налаштування» кабінету: формат часу, «Мій пояс», мова, перемикачі паспорта, підказок, тиші, руху. */

import { IS_DEMO_BUILD } from '@/lib/env';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { useMemo, useState } from 'react';
import { usePrefestData, usePrefestSite } from '@/components/prefest/PrefestContext';
import { rememberLocale, useLocaleLinks } from '@/components/prelaunch/LangSwitch';
import { trackLanguageSwitch } from '@/lib/analytics/track';
import { cn } from '@/components/primitives/cn';
import { MENU_LANGUAGES } from '@/components/shell/Menu';
import { isLocale, type Locale } from '@/i18n/locales';
import { getData } from '@/lib/data/load';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { rememberLocale as rememberSiteLocale } from '@/lib/i18n/langMemory';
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
  // Мова: на сайті свята — стор гостя, як і була; у мовному дереві мова — це адреса сторінки, тож вибір веде на цей самий
  // розділ кабінету іншою мовою і запам’ятовується так само, як у перемикачі шапки.
  const site = usePrefestSite();
  const pageLocale = useLocale() as Locale;
  const links = useLocaleLinks({ tree: site !== null });
  const guestLocale = useGuestStore((g) => g.locale);
  const pathname = usePathname() ?? '/';
  // Повний сайт (SPEC-25): мова — це збірка; вибір веде на цей самий розділ кабінету іншою мовою.
  const locale: string = site ? pageLocale : FULL_SITE_BUILD ? SITE_LOCALE : guestLocale;
  const languages = site ? MENU_LANGUAGES.filter((l) => links.some((x) => x.locale === l.code)) : MENU_LANGUAGES;
  const setLanguage = (v: string) => {
    if (!site) {
      useGuestStore.setState({ locale: v as typeof guestLocale });
      if (FULL_SITE_BUILD && isLocale(v) && v !== SITE_LOCALE) {
        rememberSiteLocale(v);
        window.location.assign(switchTarget(v, pathname, window.location.search, '#settings'));
      }
      return;
    }
    const href = links.find((x) => x.locale === v)?.href;
    if (!href || v === pageLocale) return;
    trackLanguageSwitch(v, 'account-settings', pageLocale);
    rememberLocale(v as Locale);
    window.location.assign(`${href}#settings`);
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
