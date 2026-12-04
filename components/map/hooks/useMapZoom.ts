/**
 * Масштаб і переміщення мапи поясів (рішення власника 2026-11-02, дошка `Desk-Map-Base`): колесо миші, перетягування,
 * щипок двома пальцями, кнопки «−» / «+» / «Скинути»; масштаб 1–8×. `view` — масштаб `k` і зсув (x, y) у пікселях
 * рамки (`boxRef`); мапа з нього міняє `viewBox` SVG (векторно, без втрати якості), а точки — свої координати.
 * Мапа не виходить за рамку.
 * - Колесо (десктоп, передстарт 1.7): масштаб — лише Ctrl + колесо (Mac: ⌘ чи Ctrl) і щипок тачпада (браузер дає його
 *   колесом з `ctrlKey`, Safari — подіями `gesture*`). Звичайне колесо прокручує сторінку (без `preventDefault`), а
 *   `MapWheelHint` показує підказку «Ctrl + колесо — щоб наблизити».
 * - Дотик: один палець завжди прокручує сторінку; два пальці — масштаб і рух мапою разом (рішення власника 2026-11-03:
 *   на телефоні кнопок масштабу немає, мапа не «ловить» прокрутку). Миша на десктопі тягне мапу як раніше.
 * - Після перетягування клік (по поясу, місту) не спрацьовує.
 * - Передстарт, щипок пальцями (пакет 5.4 — плавність на середньому Android): під час жесту React мапу не
 *   перемальовує — сцена (`[data-zone-map-stage]`) лише зсувається й масштабується CSS-трансформацією (композитор, раз
 *   на кадр); новий `viewBox` записується один раз, коли пальці відпустили, і трансформація знімається в тому ж кадрі.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';

export const MIN_K = 1;
export const MAX_K = 8;
const WHEEL_SENS = 0.0015;
const STEP = 1.6;
const DRAG_PX = 4;

export interface MapView {
  k: number;
  x: number;
  y: number;
}

const START: MapView = { k: 1, x: 0, y: 0 };
/** Щипок без перемальовування React (передстарт, 5.4). */
const COMPOSITED_PINCH = IS_PRELAUNCH_BUILD;
const STAGE = '[data-zone-map-stage]';

function clampView(v: MapView, w: number, h: number): MapView {
  const k = Math.min(MAX_K, Math.max(MIN_K, v.k));
  const minX = w - w * k;
  const minY = h - h * k;
  return { k, x: Math.min(0, Math.max(minX, v.x)), y: Math.min(0, Math.max(minY, v.y)) };
}

/** `ready` — рамка вже в DOM (геометрія завантажена): тоді й чіпляємо слухачі. */
export function useMapZoom(boxRef: RefObject<HTMLElement | null>, ready = true) {
  const [view, setViewState] = useState<MapView>(START);
  // Пальців на мапі (дотик): щипок пальцями веде обробник вказівників, тож події `gesture*` (iOS) тоді не чіпаємо.
  const touchesRef = useRef(0);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const viewRef = useRef(view);
  const setView = useCallback((v: MapView) => {
    viewRef.current = v;
    setViewState(v);
  }, []);

  const size = () => {
    const r = boxRef.current?.getBoundingClientRect();
    return { w: r?.width ?? 1, h: r?.height ?? 1, left: r?.left ?? 0, top: r?.top ?? 0 };
  };

  /** Масштаб `k` навколо точки (px, py) у координатах рамки. */
  const zoomAt = useCallback(
    (k: number, px: number, py: number) => {
      const { w, h } = size();
      const v = viewRef.current;
      const nk = Math.min(MAX_K, Math.max(MIN_K, k));
      const r = nk / v.k;
      setView(clampView({ k: nk, x: px - (px - v.x) * r, y: py - (py - v.y) * r }, w, h));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const zoomBy = useCallback(
    (factor: number) => {
      const { w, h } = size();
      zoomAt(viewRef.current.k * factor, w / 2, h / 2);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [zoomAt],
  );
  const zoomIn = useCallback(() => zoomBy(STEP), [zoomBy]);
  const zoomOut = useCallback(() => zoomBy(1 / STEP), [zoomBy]);
  const reset = useCallback(() => setView(START), [setView]);

  // Колесо: нативний слухач (passive: false), щоб preventDefault спрацював для Ctrl / ⌘ + колесо.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    // Safari (Mac): щипок тачпада — `gesturestart/change/end` зі `scale` від початку жесту.
    let gesture: { k: number } | null = null;
    const onWheel = (e: WheelEvent) => {
      // Звичайне колесо — сторінка прокручується (підказку показує `MapWheelHint`).
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault(); // і браузер не масштабує сторінку
      if (gesture) return; // Safari вже веде щипок подіями `gesture*`
      const v = viewRef.current;
      const { left, top } = size();
      zoomAt(v.k * Math.exp(-e.deltaY * WHEEL_SENS), e.clientX - left, e.clientY - top);
    };
    type GestureLike = Event & { scale?: number; clientX?: number; clientY?: number };
    const onGestureStart = (e: Event) => {
      if (touchesRef.current > 0) return;
      e.preventDefault();
      gesture = { k: viewRef.current.k };
    };
    const onGestureChange = (e: Event) => {
      if (!gesture || touchesRef.current > 0) return;
      e.preventDefault();
      const g = e as GestureLike;
      const { w, h, left, top } = size();
      const px = typeof g.clientX === 'number' ? g.clientX - left : w / 2;
      const py = typeof g.clientY === 'number' ? g.clientY - top : h / 2;
      zoomAt(gesture.k * (g.scale ?? 1), px, py);
    };
    const onGestureEnd = (e: Event) => {
      if (!gesture) return;
      e.preventDefault();
      gesture = null;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', onGestureStart);
    el.addEventListener('gesturechange', onGestureChange);
    el.addEventListener('gestureend', onGestureEnd);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', onGestureStart);
      el.removeEventListener('gesturechange', onGestureChange);
      el.removeEventListener('gestureend', onGestureEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boxRef, zoomAt, ready]);

  // Перетягування й щипок: вказівники (миша, палець, перо).
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const pts = new Map<number, { x: number; y: number }>();
    let drag: { x: number; y: number; vx: number; vy: number; moved: boolean } | null = null;
    // Два пальці: початкова відстань, середня точка й вигляд — масштаб навколо неї й рух за нею.
    let pinch: { d: number; mx: number; my: number; v: MapView; touch: boolean } | null = null;
    let suppress = false;
    // Щипок пальцями (передстарт): вигляд під пальцями, ще не записаний у стан, і кадр, що його малює трансформацією.
    let live: MapView | null = null;
    let raf = 0;
    const paint = () => {
      raf = 0;
      const stage = el.querySelector<HTMLElement>(STAGE);
      if (!stage || !live) return;
      const v0 = viewRef.current;
      const sc = live.k / v0.k;
      stage.style.transform = `translate3d(${live.x - sc * v0.x}px, ${live.y - sc * v0.y}px, 0) scale(${sc})`;
    };
    const commit = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      const v = live;
      live = null;
      if (v) setView(v);
      else delete el.dataset.gesture;
    };
    const local = (e: PointerEvent) => {
      const { left, top } = size();
      return { x: e.clientX - left, y: e.clientY - top };
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pts.set(e.pointerId, local(e));
      if (e.pointerType === 'touch') touchesRef.current = pts.size;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = {
          d: Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1,
          mx: (a!.x + b!.x) / 2,
          my: (a!.y + b!.y) / 2,
          v: viewRef.current,
          touch: COMPOSITED_PINCH && e.pointerType === 'touch',
        };
        if (pinch.touch) el.dataset.gesture = 'true';
        drag = null;
        return;
      }
      // Один палець — прокрутка сторінки, мапу не тягнемо.
      if (e.pointerType === 'touch') return;
      const p = local(e);
      drag = { x: p.x, y: p.y, vx: viewRef.current.x, vy: viewRef.current.y, moved: false };
    };
    const onMove = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, local(e));
      if (pinch && pts.size >= 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        const mx = (a!.x + b!.x) / 2;
        const my = (a!.y + b!.y) / 2;
        suppress = true;
        const { w, h } = size();
        const v0 = pinch.v;
        const k = Math.min(MAX_K, Math.max(MIN_K, v0.k * (d / pinch.d)));
        // Точка мапи під початковою серединою пальців лишається під поточною серединою.
        const next = clampView({ k, x: mx - ((pinch.mx - v0.x) / v0.k) * k, y: my - ((pinch.my - v0.y) / v0.k) * k }, w, h);
        if (pinch.touch) {
          live = next;
          if (!raf) raf = requestAnimationFrame(paint);
        } else setView(next);
        return;
      }
      if (!drag) return;
      const p = local(e);
      const dx = p.x - drag.x;
      const dy = p.y - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < DRAG_PX) return;
      if (!drag.moved) {
        drag.moved = true;
        suppress = true;
        el.setPointerCapture?.(e.pointerId);
      }
      const { w, h } = size();
      setView(clampView({ k: viewRef.current.k, x: drag.vx + dx, y: drag.vy + dy }, w, h));
    };
    const onUp = (e: PointerEvent) => {
      pts.delete(e.pointerId);
      if (e.pointerType === 'touch') touchesRef.current = pts.size;
      if (pts.size < 2) {
        if (pinch?.touch) commit();
        pinch = null;
      }
      if (pts.size === 0) drag = null;
    };
    // Клік після перетягування чи щипка гаситься (не відкриваємо пояс чи місто випадково).
    const onClick = (e: MouseEvent) => {
      if (!suppress) return;
      suppress = false;
      e.stopPropagation();
      e.preventDefault();
    };
    const onDownReset = () => {
      suppress = false;
    };
    // Два пальці — жест мапи, не сторінки: браузер їх не прокручує й не масштабує (один палець — як звичайно).
    const onTouch = (e: TouchEvent) => {
      if (e.touches.length >= 2 && e.cancelable) e.preventDefault();
    };
    el.addEventListener('touchstart', onTouch, { passive: false });
    el.addEventListener('touchmove', onTouch, { passive: false });
    el.addEventListener('pointerdown', onDownReset, true);
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('click', onClick, true);
    return () => {
      el.removeEventListener('touchstart', onTouch);
      el.removeEventListener('touchmove', onTouch);
      el.removeEventListener('pointerdown', onDownReset, true);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('click', onClick, true);
      if (raf) cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boxRef, zoomAt, ready]);

  // Щипок записано в стан (новий `viewBox` уже в DOM): знімаємо трансформацію сцени до відмальовування кадру — без блимання.
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el?.dataset.gesture) return;
    const stage = el.querySelector<HTMLElement>(STAGE);
    if (stage) stage.style.transform = '';
    delete el.dataset.gesture;
  }, [boxRef, view]);

  // Зміна розміру рамки: тримаємо сцену в межах.
  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(() => {
      const { w, h } = size();
      setBox((b) => (b.w === w && b.h === h ? b : { w, h }));
      setView(clampView(viewRef.current, w, h));
    });
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boxRef, ready]);

  return { view, box, zoomIn, zoomOut, reset };
}
