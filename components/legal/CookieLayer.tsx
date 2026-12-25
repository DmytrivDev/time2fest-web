'use client';

/**
 * Згода на cookies у макеті (B-COOKIES, FR-065; рішення 2026-11-02, дошки `Desk-Cookies-Bar`, `Desk-Cookies-Design`).
 * - `CookieLayer` — у макеті одразу після `SkipLinks` (у DOM рано): плашка внизу екрана, `position: fixed`.
 *   Десктоп — `bar` завширшки з колонку відео (чат праворуч не закриває); телефон вертикально — `card` над «Розгорнути
 *   чат»; телефон горизонтально — `bar` компактний на всю ширину;
 * - плашка ніколи не лягає на відео (правило YouTube): коли між низом відео й низом екрана для неї немає місця, вона
 *   виїжджає вниз і повертається, щойно відео прокрутили вище;
 * - × — те саме, що «Лише необхідні»; «Налаштувати» — плашка зникає, `CookieSettings` відкривається через
 *   `OverlayManager` (на місці чату / шторкою); закрили без вибору — плашка повертається;
 * - `CookieFooter` — футер із «Налаштування cookies» (відкриває вікно налаштувань будь-коли).
 * Згода «Відео з Facebook» пишеться в `guest.consent.facebookVideo` — її ж читає картка плеєра `FacebookConsentCard`.
 */
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { CookieBanner, CookieSettings, type CookieChoices, type CookieVariant } from '@/components/legal/Cookies';
import { Footer } from '@/components/shell/Footer';
import { useChatColumn, useHasOverlayManager, useOverlay } from '@/components/shell/OverlayManager';
import { SideDialog } from '@/components/shell/SideDialog';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { ACCEPT_ALL, applyConsent, dismissSaveFailed, NECESSARY_ONLY, retryConsent, useConsentSaveFailed } from '@/lib/offers/cookieFlow';
import { useGuestStore } from '@/stores/guest';

export const COOKIES_WINDOW_ID = 'O-COOKIES';

/**
 * Необов’язкові категорії повного сайту (редакція документів 2026-12-21, SPEC-22b): «Аналітика» (Plerdy, Google
 * Analytics), «Реклама» (Google Ads, Meta Pixel) і «Відео з Facebook». «Прийняти» (`ACCEPT_ALL`) вмикає всі три —
 * тож у «Налаштуваннях cookies» кожну з них можна вимкнути окремо.
 */
export const SITE_OPTIONAL_COOKIES: readonly (keyof CookieChoices)[] = ['analytics', 'marketing', 'facebookVideo'];

const noopSubscribe = () => () => undefined;
/** `false` на сервері й під час гідратації: збережена згода читається лише на клієнті, тож розмітка збігається. */
export function useHydrated(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

const LANDSCAPE = '(orientation: landscape)';
function subscribeLandscape(cb: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
  const mq = window.matchMedia(LANDSCAPE);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}
function useLandscape(): boolean {
  return useSyncExternalStore(subscribeLandscape, () => !!window.matchMedia?.(LANDSCAPE).matches, () => false);
}

/** Відступ плашки від низу екрана на десктопі (дошка: 16 px). */
const EDGE = 16;
/** Запас між низом відео й верхом плашки. */
const GAP = 8;

const WIDE = '(min-width: 768px)';
function subscribeWide(cb: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
  const mq = window.matchMedia(WIDE);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}
function useWide(): boolean {
  return useSyncExternalStore(subscribeWide, () => !!window.matchMedia?.(WIDE).matches, () => false);
}

/**
 * Повний сайт (SPEC-22b): уже за цієї ширини колонки смуга в один ряд стискає текст у вузьку високу смужку, тож у вужчій
 * колонці — картка у два ряди (той самий `card`, що на телефоні).
 */
export const MIN_BAR_COLUMN = 720;
/** Повний сайт: найширша смуга без відео — як на time2fest.com (`.cookieBar`, 1040 px по центру). */
const MAX_BAR = 1040;
/** Повний сайт, сторінки без колонки чату й відео (пас, вхід, документи, допомога, 404): геометрія time2fest.com. */
export const SITE_BAR_STYLE: CSSProperties = {
  left: EDGE,
  right: EDGE,
  bottom: `calc(${EDGE}px + env(safe-area-inset-bottom, 0px))`,
  marginInline: 'auto',
  maxWidth: MAX_BAR,
};

/**
 * Сторінки без менеджера вікон (повний сайт: пас, вхід, документи, 404): «Налаштування cookies» відкривається бічним
 * вікном самого `CookieLayer` — стан тут, бо кнопка може бути й у підвалі.
 */
const fallbackSettings = { open: false, subs: new Set<() => void>() };
function setFallbackSettings(open: boolean) {
  fallbackSettings.open = open;
  fallbackSettings.subs.forEach((f) => f());
}
function useFallbackSettings(): boolean {
  return useSyncExternalStore(
    (cb) => {
      fallbackSettings.subs.add(cb);
      return () => fallbackSettings.subs.delete(cb);
    },
    () => fallbackSettings.open,
    () => false,
  );
}

/** Видимий прямокутник відео (хост плеєра) або `null`, коли відео немає чи воно сховане. */
function videoRect(): DOMRect | null {
  // Кімната перегляду: «відео» — уся сітка вікон (плашка не лягає на жодне вікно й має ширину сітки).
  const grid = document.querySelector<HTMLElement>('[data-video-column]');
  if (grid) {
    const g = grid.getBoundingClientRect();
    if (g.width > 0 && g.height > 0) return g;
  }
  const host = document.querySelector<HTMLElement>('[data-facebook-player]') ?? document.querySelector<HTMLElement>('[data-player-host]');
  if (!host || getComputedStyle(host).visibility === 'hidden') return null;
  const r = host.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? r : null;
}

/** Колонка під плашку на десктопі: ширина відео, а без відео — вміст `<main>` без бічних відступів. */
function columnBox(): { left: number; width: number } | null {
  const v = videoRect();
  if (v) return { left: Math.round(v.left), width: Math.round(v.width) };
  const main = document.getElementById('main');
  if (!main) return null;
  const r = main.getBoundingClientRect();
  const cs = getComputedStyle(main);
  const pl = parseFloat(cs.paddingLeft) || 0;
  const pr = parseFloat(cs.paddingRight) || 0;
  return { left: Math.round(r.left + pl), width: Math.round(r.width - pl - pr) };
}

/**
 * Де стоїть плашка і чи вона схована, бо лягла б на відео. Перевірка — на прокрутку, зміну розмірів і зміну самої
 * плашки; позиція «вдома» рахується без зсуву анімації (`bottom` і висота з розмітки).
 */
export function useBarGeometry(el: HTMLElement | null, column: boolean, active: boolean) {
  const [box, setBox] = useState<{ left: number; width: number } | null>(null);
  const [overVideo, setOverVideo] = useState(false);
  // Колонка — відео (сітка кімнати чи плеєр), а не вміст `<main>`.
  const [video, setVideo] = useState(false);
  useEffect(() => {
    if (!active || !el) return;
    let frame = 0;
    const check = () => {
      frame = 0;
      if (column) {
        const next = columnBox();
        setBox((prev) => (prev && next && prev.left === next.left && prev.width === next.width ? prev : next));
      }
      const v = videoRect();
      setVideo(v !== null);
      if (!v) {
        setOverVideo(false);
        return;
      }
      const r = el.getBoundingClientRect();
      const top = window.innerHeight - (parseFloat(getComputedStyle(el).bottom) || 0) - el.offsetHeight;
      const across = v.left < r.right && v.right > r.left;
      setOverVideo(across && v.bottom > top - GAP && v.top < window.innerHeight);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    check();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
    ro?.observe(el);
    const host = document.querySelector<HTMLElement>('[data-player-host]');
    if (host) ro?.observe(host);
    const main = document.getElementById('main');
    if (main) ro?.observe(main);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      ro?.disconnect();
    };
  }, [el, column, active]);
  return { box, overVideo, video };
}

function SettingsWindow({ optional }: { optional?: readonly (keyof CookieChoices)[] }) {
  const consent = useGuestStore((s) => s.consent);
  const failed = useConsentSaveFailed();
  const overlay = useOverlay();
  const close = (id: string) => {
    overlay.close(id);
    setFallbackSettings(false);
  };
  return (
    <CookieSettings
      optional={optional}
      value={{ analytics: consent.analytics, marketing: consent.marketing, facebookVideo: consent.facebookVideo }}
      saveFailed={failed}
      onRetry={() => {
        if (retryConsent()) close(COOKIES_WINDOW_ID);
      }}
      onSave={(choices: CookieChoices) => {
        if (applyConsent(choices)) close(COOKIES_WINDOW_ID);
      }}
    />
  );
}

/** Відкрити «Налаштування cookies» (з плашки й з футера); `optional` — категорії сайту (див. `CookieSettings`). */
export function useCookieSettings(optional?: readonly (keyof CookieChoices)[]): () => void {
  const t = useTranslations('cookies');
  const { open } = useOverlay();
  const managed = useHasOverlayManager();
  const title = t('settingsTitle');
  return useCallback(
    // Як вікна пасу й чайових: на місці чату, на телефоні — той самий шар без затемнення і тієї ж висоти. Без менеджера
    // вікон (повний сайт поза `(live)`) — бічне вікно `CookieLayer`.
    () =>
      managed || !FULL_SITE_BUILD
        ? open({ id: COOKIES_WINDOW_ID, kind: 'form', title, content: <SettingsWindow optional={optional} /> })
        : setFallbackSettings(true),
    [open, title, optional, managed],
  );
}

/** Нижній відступ сторінки на висоту плашки, поки вона є: низ сторінки (футер) не ховається під нею. */
export function useReservedBottom(el: HTMLElement | null, active: boolean) {
  useEffect(() => {
    if (!active || !el) return;
    const prev = document.body.style.paddingBottom;
    const apply = () => {
      const bottom = parseFloat(getComputedStyle(el).bottom) || 0;
      document.body.style.paddingBottom = `${Math.ceil(el.offsetHeight + bottom + EDGE)}px`;
    };
    apply();
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(apply);
      ro.observe(el);
    }
    // Плашка піднімається над згорнутим чатом (`html[data-has-chat-dock]`), а розміру не міняє: відступ — і на зміну
    // атрибутів `<html>` (2026-12-23; чат міг з'явитися вже після першого виміру — низ футера ховався під плашкою).
    const mo = typeof MutationObserver === 'function' ? new MutationObserver(apply) : undefined;
    mo?.observe(document.documentElement, { attributes: true });
    return () => {
      ro?.disconnect();
      mo?.disconnect();
      document.body.style.paddingBottom = prev;
    };
  }, [el, active]);
}

/**
 * Плашка одразу над згорнутим чатом (2026-12-23): макет (і плашка) гідратується раніше за сторінку, а `ChatDock` ставить
 * `html[data-has-chat-dock]` лише своїм ефектом після гідратації сторінки, хоча сам він уже є в статичному HTML. Плашка
 * з'являлась унизу поверх чату й за кілька секунд підскакувала на 56 px (CLS 0.046 на телефоні з повільною мережею).
 * Тепер, якщо вікно чату вже в розмітці, той самий атрибут ставимо до першого кадру плашки; `ChatDock` потім ставить його
 * сам і знімає, коли зникає. Лише портрет: в альбомі згорнутий чат місця внизу не займає (`useChatDockLayout`).
 */
export function useEarlyDockLift(active: boolean) {
  useLayoutEffect(() => {
    if (!active) return;
    const html = document.documentElement;
    if (!html.hasAttribute('data-has-chat-dock') && document.querySelector('[data-chat-dock]')) {
      html.setAttribute('data-has-chat-dock', '');
    }
  }, [active]);
}

/**
 * В макеті, одразу після посилань-пропусків. Повний сайт (SPEC-22b) — на кожній сторінці: у `(live)` тут, поза ним —
 * з підвалом (`components/shell/Footer`); геометрія — `fullGeometry`.
 */
export function CookieLayer() {
  const t = useTranslations('cookies');
  const hydrated = useHydrated();
  const answered = useGuestStore((s) => s.consent.answered);
  const failed = useConsentSaveFailed();
  const openSettings = useCookieSettings(SITE_OPTIONAL_COOKIES);
  const { current } = useOverlay();
  const managed = useHasOverlayManager();
  const fallbackOpen = useFallbackSettings();
  const column = useChatColumn();
  const landscape = useLandscape();
  const wide = useWide();
  const [el, setEl] = useState<HTMLElement | null>(null);

  // «Налаштувати»: поки вікно налаштувань відкрите, плашки немає.
  const settingsOpen = current?.id === COOKIES_WINDOW_ID || fallbackOpen;
  const visible = hydrated && (!answered || failed) && !settingsOpen;
  const { box, overVideo, video } = useBarGeometry(el, column, visible);
  useEarlyDockLift(FULL_SITE_BUILD && visible && !column && !landscape);
  useReservedBottom(el, visible);

  // Без менеджера вікон (поза `(live)`) налаштування — бічне вікно тут (кнопка й у підвалі, тож і без плашки).
  const fallback =
    FULL_SITE_BUILD && !managed ? (
      <SideDialog open={fallbackOpen} onOpenChange={setFallbackSettings} title={t('settingsTitle')}>
        <SettingsWindow optional={SITE_OPTIONAL_COOKIES} />
      </SideDialog>
    ) : null;
  if (!visible) return fallback;

  const g = FULL_SITE_BUILD
    ? fullGeometry({ column, landscape, wide, managed, box, video })
    : {
        variant: (column || landscape ? 'bar' : 'card') as CookieVariant,
        compact: !column && landscape,
        style: column && box ? { left: box.left, width: box.width, bottom: EDGE } : undefined,
        phone: !column,
        waiting: column && !box,
      };
  return (
    <>
      <CookieBanner
        ref={setEl}
        variant={g.variant}
        compact={g.compact}
        hidden={overVideo || g.waiting}
        saveFailed={failed}
        style={g.style}
        className={g.phone ? 't2f-cookie-phone' : undefined}
        onAccept={() => applyConsent(ACCEPT_ALL)}
        onNecessaryOnly={() => applyConsent(NECESSARY_ONLY)}
        onClose={() => (failed ? dismissSaveFailed() : applyConsent(NECESSARY_ONLY))}
        onCustomize={openSettings}
        onRetry={() => {
          retryConsent();
        }}
      />
      {fallback}
    </>
  );
}

type Geometry = { variant: CookieVariant; compact: boolean; style: CSSProperties | undefined; phone: boolean; waiting: boolean };

/**
 * Де стоїть плашка повного сайту (SPEC-22b, еталон — time2fest.com):
 * - колонка чату (`(live)`, десктоп і планшет-альбом): у колонці відео, а без відео — у колонці вмісту, не ширше 1040 px по
 *   центру (як на time2fest.com, але чат праворуч не закриває); колонка вужча за 720 px — картка у два ряди тієї ж ширини,
 *   а не смуга з тексту завширшки кілька слів;
 * - сторінки без чату й відео (пас, вхід, документи, допомога, 404) від 768 px — смуга time2fest.com (`SITE_BAR_STYLE`);
 * - телефон і планшет-портрет у `(live)` — як було (картка над «Розгорнути чат»; горизонтально — компактна смуга).
 */
export function fullGeometry({
  column,
  landscape,
  wide,
  managed,
  box,
  video,
}: {
  column: boolean;
  landscape: boolean;
  wide: boolean;
  managed: boolean;
  box: { left: number; width: number } | null;
  video: boolean;
}): Geometry {
  if (column && managed) {
    if (!box) return { variant: 'bar', compact: false, style: undefined, phone: false, waiting: true };
    const width = video ? box.width : Math.min(box.width, MAX_BAR);
    const left = video ? box.left : box.left + Math.round((box.width - width) / 2);
    return {
      variant: width < MIN_BAR_COLUMN ? 'card' : 'bar',
      compact: false,
      style: { left, width, bottom: EDGE },
      phone: false,
      waiting: false,
    };
  }
  if (wide && !managed) return { variant: 'bar', compact: false, style: SITE_BAR_STYLE, phone: false, waiting: false };
  return { variant: column || landscape ? 'bar' : 'card', compact: !column && landscape, style: undefined, phone: true, waiting: false };
}

/** Футер макета з робочим «Налаштування cookies». */
export function CookieFooter() {
  const openSettings = useCookieSettings(SITE_OPTIONAL_COOKIES);
  // Плашку `(live)` ставить сам макет (`CookieLayer` одразу після посилань-пропусків) — підвал другої не ставить.
  return <Footer onCookiesClick={openSettings} cookieLayer={false} />;
}
