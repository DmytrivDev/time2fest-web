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
 * в кімнаті (картка кімнати `roomShareSvg`, посилання, WhatsApp, системне вікно), посилання — на цю сторінку; на десктопі
 * відкривається на місці чату, як у кімнаті (`#chat-slot`), на телефоні — шторкою.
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
import { useOverlay } from '@/components/shell/OverlayManager';
import { ShareContent } from '@/components/stamp/Share';
import { useMedia, usePhone } from '@/lib/hooks/useMedia';
import type { Author, ChatMessage } from '@/lib/data/types';
import { formatClock, formatCountdown } from '@/lib/i18n/time';
import { PAGES } from '@/lib/prelaunch/href';
import { sceneFile } from '@/lib/prelaunch/kits';
import type { SiteData } from '@/lib/prelaunch/site';
import { roomShareSvg } from '@/lib/room/shareRoomImage';
import { useNow } from '@/lib/time/TimeProvider';
import pg from './site.module.css';
import r from './roomInfo.module.css';
import { SiteShell } from './SiteShell';

/** Вікна макета: дві сусідні північ — Париж (головне вікно, звук тут) і Лондон годиною пізніше. */
const WINDOWS = ['FR', 'GB'] as const;
/** Кімната вміщує 4 вікна (телефон — 2, але макет показує ті самі два). */
const LIMIT = 4;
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
  ['liam', 'Greetings from Sydney — we’re already in the new year 🎆', 34, { fireworks: { count: 6, mine: false } }],
  ['kenji', 'あけましておめでとうございます！', 29],
  ['aisha', 'Happy New Year from Dubai! 🥂', 22, { glasses: { count: 3, mine: false } }],
  ['sofia', '¡Saludos desde México! Aún nos quedan horas 😄', 15],
  ['ola', 'Oglądamy Paryż i Londyn razem 🎉', 9, { clap: { count: 4, mine: false } }],
  ['james', 'London in an hour — who’s staying for Big Ben?', 5],
  ['amelie', 'Bonne année à tous ! On attend la tour Eiffel ✨', 2, { sparkles: { count: 7, mine: false } }],
];
/**
 * Скільки рядків чату показує макет: стрічка статична (з першого повідомлення, без прокрутки), тож лише ті, що
 * вміщаються цілими. Колонка поруч із вікнами (від 1200 px) вміщає 5, колонка під вікнами (360 px заввишки) — 3.
 */
const LINES_WIDE = 5;
const LINES_NARROW = 3;
/** Чат поруч із вікнами — межа сітки макета в `roomInfo.module.css`. */
const WIDE_QUERY = '(min-width: 1200px)';

function Body() {
  const t = useTranslations('prelaunch.roomInfo');
  const tChat = useTranslations('chat');
  const { model, data, site } = usePrefest();
  const overlay = useOverlay();
  const phone = usePhone();
  const now = useNow();
  const wideChat = useMedia(WIDE_QUERY);

  // Вікна: країна, головний пояс, місто, північ і сцена набору (як на сторінці країни).
  const windows = useMemo(
    () =>
      WINDOWS.flatMap((iso, slot) => {
        const country = data.countriesByIso.get(iso);
        const pc = model.countriesByIso.get(iso);
        const main = pc?.main ?? pc?.zones[0];
        const zone = main ? data.zonesById.get(main.zoneId) : undefined;
        if (!country || !zone) return [];
        const city = main?.city ?? country.name.uk;
        const scene = sceneFile(iso, zone.id, true);
        return [{ slot, iso, country, zone, city, scene, title: `${country.name.uk} · ${city}` }];
      }),
    [data, model],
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
            roomShareSvg(ratio, cells, {
              eyebrow: t('cardEyebrow'),
              title: t('cardTitle'),
              caption: t('cardCaption'),
              brand: 'Time2Fest',
            })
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
                  key={w.iso}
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
                      traditions={false}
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
            {/* id = CHAT_SLOT_ID: «Поділитися» на десктопі відкривається тут, на місці чату, як у кімнаті. */}
            <div id="chat-slot" className={r.chatSlot} />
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
    <SiteShell site={site} current="room" page="S-PL-ROOM">
      <Body />
    </SiteShell>
  );
}
