'use client';

/**
 * «Як працює кімната» мовного дерева (передстарт 2.6, рішення власника 2026-12-02 п. 4): кімнати перегляду на
 * передстартовому сайті немає — замість неї сторінка-пояснення з макетом кімнати з наявних частин кімнати
 * (`components/room`, `components/chat`) на статичних даних:
 *   заголовок і вступ · макет: два вікна (`RoomWindowCard`: смуга з прапором і назвою, на місці плеєра — сцена відліку
 *   `CountdownScene`, як на сторінці країни; YouTube-плеєра немає й нічого поверх нього) · рядок кімнати (`RoomInfoBar`:
 *   «Кімната перегляду · 2 з 4», відлік до найближчої півночі у вікнах, «Поділитися») · колонка чату (`Chat`: прапор і
 *   ім’я кожного; стрічка статична — з першого повідомлення, без прокрутки й смуги паузи) · «Що буде в кімнаті» (рамка «Коротко» «Цін») · «Як працює кімната» (`RoomHowTo`, 4 картки кімнати).
 * Без «Додати трансляцію», без «⋯» (рішення власника) і без «Режиму вечірки» (його сторінки на передстарті ще немає).
 * Вікна й чат — картинка (`inert`): не натискаються й не потрапляють у Tab. Діє лише «Поділитися»: те саме вікно, що
 * в кімнаті (картка кімнати — листівка A `useRoomPostcard`, пакет 6.8, посилання, WhatsApp, системне вікно), посилання — на цю сторінку; на десктопі
 * відкривається в прикріпленій бічній панелі сайту (пакет 3.1, як меню), на телефоні — шторкою.
 * Тексти фактів — з наявних текстів кімнати й передстарту (31 грудня, YouTube, штамп опівночі, безплатно).
 */
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { Chat } from '@/components/chat/Chat';
import legal from '@/components/legal/legal.module.css';
import { CountdownScene } from '@/components/player/CountdownScene';
import p from '@/components/prefest/prefest.module.css';
import { usePrefest } from '@/components/prefest/PrefestContext';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { RoomHowTo } from '@/components/room/parts/RoomHowTo';
import { RoomInfoBar } from '@/components/room/parts/RoomInfoBar';
import { RoomWindowCard } from '@/components/room/parts/RoomWindowCard';
import rs from '@/components/room/room.module.css';
import { useRoomPostcard } from '@/components/room/hooks/useRoomPostcard';
import { useOverlay } from '@/components/shell/OverlayManager';
import { ShareContent } from '@/components/stamp/Share';
import { useMedia, usePhone } from '@/lib/hooks/useMedia';
import type { Author, ChatMessage } from '@/lib/data/types';
import { SITE_HOST } from '@/lib/config/site';
import { formatClock, formatCountdown } from '@/lib/i18n/time';
import { PAGES } from '@/lib/prelaunch/href';
import type { SiteData } from '@/lib/prelaunch/site';
import { useNow } from '@/lib/time/TimeProvider';
import pg from './site.module.css';
import r from './roomInfo.module.css';
import { kitSceneFor } from './KitScene';
import { broadcastInfo } from '@/lib/prelaunch/broadcastStatus';
import { isRasterScene, RasterSceneArt } from './RasterSceneArt';
import { SiteShell } from './SiteShell';

/**
 * Вікна макета (пакет 4.18, рішення власника 2026-12-04): на десктопі — 4, як у справжній кімнаті: Сідней (головне вікно,
 * звук тут), Дубай, Лондон, Нью-Йорк; на телефоні кімната вміщує 2 — перші два. Місто й сцена — з графіка святкувань.
 */
const WINDOWS = [
  { iso: 'AU', zoneId: 'utc+1100' },
  { iso: 'AE', zoneId: 'utc+0400' },
  { iso: 'GB', zoneId: 'utc+0000' },
  { iso: 'US', zoneId: 'utc-0500' },
] as const;
/** Телефон (5.14): 2 вікна — Франція · Париж і Велика Британія · Лондон. */
const WINDOWS_PHONE = [
  { iso: 'FR', zoneId: 'utc+0100' },
  { iso: 'GB', zoneId: 'utc+0000' },
] as const;
/** Кімната вміщує 4 вікна (телефон — 2). */
const LIMIT = 4;
const LIMIT_PHONE = 2;
const SHARE_ID = 'O-ROOM-SHARE';

/** Пункти «Що буде в кімнаті». */
const FACTS = ['streams', 'chat', 'stamp', 'windows', 'share'] as const;

/** Чат макета: різні країни й мови, як у чаті свята (повідомлення не перекладаються). */
const PEOPLE: Record<string, Author> = {
  liam: { id: 'demo-liam', nick: 'Liam', flagCode: 'AU', badges: [] },
  amelie: { id: 'demo-amelie', nick: 'Amélie', flagCode: 'FR', badges: [] },
  sofia: { id: 'demo-sofia', nick: 'Sofía', flagCode: 'MX', badges: [] },
  kenji: { id: 'demo-kenji', nick: 'Kenji', flagCode: 'JP', badges: [] },
  james: { id: 'demo-james', nick: 'James', flagCode: 'GB', badges: [] },
  aisha: { id: 'demo-aisha', nick: 'Aisha', flagCode: 'AE', badges: [] },
  ola: { id: 'demo-ola', nick: 'Ola', flagCode: 'PL', badges: [] },
};
const LINES: readonly [keyof typeof PEOPLE, string, number, ChatMessage['reactions']?][] = [
  ['liam', 'Greetings from Sydney — the Harbour Bridge is ready 🎆', 58, { fireworks: { count: 6, mine: false } }],
  ['kenji', 'あけましておめでとうございます！', 52],
  ['aisha', 'Dubai is next — Burj Khalifa in a few hours 🥂', 47, { glasses: { count: 3, mine: false } }],
  ['sofia', '¡Saludos desde México! Aún nos quedan horas 😄', 41],
  ['ola', 'Oglądam Sydney i Dubaj naraz 🎉', 36, { clap: { count: 4, mine: false } }],
  ['james', 'London later tonight — who’s staying for Big Ben?', 30],
  ['amelie', 'Bonne année à tous ! ✨', 24, { sparkles: { count: 7, mine: false } }],
  ['liam', 'The fireworks over the harbour were unreal 🤩', 19],
  ['kenji', 'Watching from Tokyo, next stop New York 🗽', 14],
  ['aisha', 'Love seeing everyone’s flags here ❤️', 9, { heart: { count: 5, mine: false } }],
  ['sofia', 'Times Square con cuatro ventanas a la vez 😍', 5],
  ['james', 'Happy New Year from London, everyone! 🥳', 2, { fireworks: { count: 3, mine: false } }],
];
/**
 * Скільки рядків чату показує макет: стрічка статична (з першого повідомлення, без прокрутки), тож лише ті, що
 * вміщаються цілими. Колонка поруч із вікнами (від 1200 px) — заввишки зі справжній чат (пакет 4.17): усі рядки, що
 * вміщаються (`Chat` ховає ті, що не влізли, — стрічка обрізається колонкою); колонка під вікнами (360 px) — 3.
 */
const LINES_WIDE = LINES.length;
const LINES_NARROW = 3;
/** Чат поруч із вікнами — межа сітки макета в `roomInfo.module.css`. */
const WIDE_QUERY = '(min-width: 1200px)';

/** До свята в картці — запрошення, без вікон наживо. */
const NO_LIVE: readonly never[] = [];

function Body() {
  const t = useTranslations('prelaunch.roomInfo');
  const tChat = useTranslations('chat');
  const { model, data, site } = usePrefest();
  const overlay = useOverlay();
  const phone = usePhone();
  const now = useNow();
  const wideChat = useMedia(WIDE_QUERY);

  // Вікна: країна, пояс, місто, північ і сцена набору (як на сторінці країни).
  const windows = useMemo(
    () =>
      (phone ? WINDOWS_PHONE : WINDOWS).slice(0, phone ? LIMIT_PHONE : LIMIT).flatMap(({ iso, zoneId }, slot) => {
        const country = data.countriesByIso.get(iso);
        const zone = data.zonesById.get(zoneId);
        if (!country || !zone) return [];
        const city = model.celebrations.find((c) => c.iso === iso && c.zoneId === zoneId)?.city ?? country.name.uk;
        const scene = kitSceneFor(model, iso, zoneId);
        return [{ slot, iso, country, zone, city, scene, title: `${country.name.uk} · ${city}` }];
      }),
    [data, model, phone],
  );

  // Відлік до найближчої півночі у вікнах — формат відліку передстарту (понад добу — з днями).
  const next = windows
    .filter((w) => now === 0 || w.zone.midnightMs > now)
    .sort((a, b) => a.zone.midnightMs - b.zone.midnightMs)[0];
  const timerText = next && now > 0 ? formatCountdown(next.zone.midnightMs - now) : '––:––:––';

  const messages = useMemo<ChatMessage[]>(() => {
    const at = windows[0]?.zone.midnightMs ?? 0;
    return LINES.slice(0, wideChat ? LINES_WIDE : LINES_NARROW).map(([who, text, minutesBefore, reactions], i) => ({
      id: `demo-${i}`,
      room: 'world',
      kind: 'regular',
      author: PEOPLE[who],
      text,
      createdAt: at - minutesBefore * 60_000,
      moderation: 'ok',
      ...(reactions ? { reactions } : {}),
    }));
  }, [windows, wideChat]);
  const lookup = useMemo(
    () => ({
      countryName: (flag: string) => data.countriesByIso.get(flag.toUpperCase())?.name.uk,
    }),
    [data],
  );

  // Картка до свята (варіант A, пакет 6.8): картинки вантажаться одразу, до кліку.
  const postcard = useRoomPostcard(data, NO_LIVE, SITE_HOST);

  // «Поділитися» — вікно кімнати з карткою кімнати; посилання — на цю сторінку.
  const openShare = () => {
    const cells = windows.map((w) => ({ city: w.city, time: formatClock(w.zone.midnightMs) }));
    const places = cells.map((c) => c.city);
    const path = site ? site.href(PAGES.room) : PAGES.room;
    const url = `${window.location.origin}${path}`;
    overlay.open({
      id: SHARE_ID,
      kind: 'form',
      title: t('shareTitle'),
      description: t('shareSub'),
      content: (
        <ShareContent
          data={{ place: places.join(' · '), time: '', url }}
          svgFor={(ratio) =>
            postcard(ratio)
          }
          previewAlt={t('previewAlt', { places: places.join(', ') })}
          shareText={t('shareText')}
          fileStem="time2fest-room"
        />
      ),
    });
  };

  return (
    <>
      <section className={cn(p.sec, p.wrap, r.head)} aria-labelledby="room-h" data-block="room-head">
        <h1 className={p.h2} id="room-h">
          {t('title')}
        </h1>
        <p className={p.intro}>{t('lead')}</p>

        <p className={r.caption} id="room-mock-caption">
          {t('mockCaption')}
        </p>
        <div className={r.mock} data-block="room-mock" role="group" aria-labelledby="room-mock-caption">
          <div className={r.room}>
            {/* Вікна — картинка: смуга вікна й сцена відліку на місці плеєра, без дій. */}
            <div
              inert
              data-room-grid=""
              data-room-layout={windows.length}
              className={cn(rs.grid, phone && rs.gridPhone)}
            >
              {windows.map((w) => (
                <RoomWindowCard
                  key={`${w.iso}-${w.zone.id}`}
                  id={`room-demo-w${w.slot}`}
                  view={{
                    slot: w.slot,
                    title: w.title,
                    flagCode: w.country.flagCode,
                    status: 'live',
                    hasSound: w.slot === 0,
                    audible: true,
                    inSchedule: false,
                    stamp: 'todo',
                  }}
                  order={w.slot}
                  pos={w.slot}
                  phone={phone}
                  only={false}
                  media={
                    <CountdownScene
                      country={w.country}
                      cityName={w.city}
                      midnightMs={w.zone.midnightMs}
                      offsetMinutes={w.zone.offsetMinutes}
                      variant="no-stream"
                      longCountdown
                      art={Boolean(w.scene)}
                      artSrc={w.scene?.src}
                      artPosition={w.scene?.position}
                      artWide={w.scene?.wide}
                      artNode={isRasterScene(w.scene) ? <RasterSceneArt scene={w.scene} sizes="(max-width: 768px) 100vw, 40vw" /> : undefined}
                      traditions={false}
                      // Підпис сцени - за статусом місця (рішення 2026-12-22): не обіцяємо трансляції там, де вона уточнюється.
                      streamStatus={broadcastInfo(w.iso, w.zone.id).status}
                      statusNote={false}
                      className="aspect-video"
                    />
                  }
                  onRemove={() => undefined}
                  onSound={() => undefined}
                />
              ))}
            </div>
            <RoomInfoBar
              phone={phone}
              count={windows.length}
              limit={LIMIT}
              soundLive
              soundTitle={windows[0]?.city ?? ''}
              nextMidnight={next?.zone.midnightMs}
              nextCities={next ? [next.city] : []}
              timerText={timerText}
              chatButton={null}
              onShare={openShare}
              party={false}
              titleAs="p"
            />
          </div>
          <div className={r.chat}>
            <div className={r.chatIn} inert>
              <Chat
                room={{ id: 'world', label: tChat('roomWorld') }}
                messages={messages}
                lookup={lookup}
                staticFeed
                className="flex-1"
              />
            </div>
          </div>
        </div>
      </section>

      <section className={cn(p.sec, p.wrap)} aria-labelledby="room-facts-h" data-block="room-facts">
        <h2 className={p.h2} id="room-facts-h">
          {t('factsTitle')}
        </h2>
        <div className={cn(legal.short, pg.pricingRefund, r.facts)}>
          <p>
            <b>{t('opensTitle')}</b> {t('opensText')}
          </p>
          <ul>
            {FACTS.map((k) => (
              <li key={k}>
                <Icon name="check" size={20} />
                <span>{t(`fact.${k}`)}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <div className={cn(p.sec, p.wrap)}>
        <RoomHowTo title={t('howtoTitle')} />
      </div>
    </>
  );
}

export function RoomInfoPage({ site }: { site: SiteData }) {
  return (
    <SiteShell site={site} current="room" page="S-PL-ROOM" pinned>
      <Body />
    </SiteShell>
  );
}
