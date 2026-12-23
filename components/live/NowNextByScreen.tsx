'use client';

/**
 * «Зараз і далі» за екраном: телефон — список (`stack`), планшет-портрет — сітка (`grid`, дошка `Tab-P-New`).
 *
 * Статичний HTML не знає екрана, тож раніше на планшеті до гідратації був список із 4 рядків, а після — сітка з 6
 * карток (перебудова на очах; CLS ≈ 0.14). Тепер (повний сайт, 2026-12-23) до гідратації в HTML обидва варіанти, а
 * показує потрібний CSS (`nowNextScreen.module.css`, той самий медіазапит, що `useTabletPortrait`); прихований має
 * `display: none` — його немає ні для зчитувача, ні для Tab. Одразу після гідратації лишається лише видимий варіант: той
 * самий вузол (ключ і місце серед дітей не змінюються), тож нічого не рухається. `id` секції (ціль «Дивитися, що вже
 * йде») — лише в одного варіанта, щоб не було двох однакових `id`. Демо — як було: варіант за `useTabletPortrait`.
 */
import type { ReactNode } from 'react';
import { TABLET_PORTRAIT_QUERY, useTabletPortrait } from '@/components/shell/OverlayManager';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { useMedia } from '@/lib/hooks/useMedia';
import x from './nowNextScreen.module.css';

export type NowNextScreenLayout = 'stack' | 'grid';

/** `render(layout, primary)`: `primary` — варіант, якому належить `id` секції. */
export function NowNextByScreen({ render }: { render: (layout: NowNextScreenLayout, primary: boolean) => ReactNode }) {
  const tabletPortrait = useTabletPortrait();
  // `null` — статичний рендер і гідратація (екран ще невідомий).
  const known = useMedia(TABLET_PORTRAIT_QUERY, null);
  if (!FULL_SITE_BUILD) return render(tabletPortrait ? 'grid' : 'stack', true);
  const both = known === null;
  return (
    <>
      {both || known === false ? (
        <div key="stack" className={x.notTablet}>
          {render('stack', true)}
        </div>
      ) : null}
      {both || known === true ? (
        <div key="grid" className={x.tablet}>
          {render('grid', !both)}
        </div>
      ) : null}
    </>
  );
}
