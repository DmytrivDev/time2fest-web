/**
 * Салют на обкладинці ролика «Що таке Time2Fest» (обкладинка A2, затверджена власником 2026-12-08;
 * макет — `video/cover-variants/a2/cover.html`).
 *
 * Безшовний цикл LOOP с: кожен вибух задано аналітично від свого віку (age = (t − start) mod LOOP), без накопиченого
 * стану, тож кадр у момент t і t + LOOP однаковий — шва немає. Координати — у кадрі 1920×1080 мапи; вибухи лише над
 * золотими й кораловими поясами. Анімація стоїть, коли обкладинки не видно або вкладка прихована; за
 * `prefers-reduced-motion` — один статичний кадр. Нічого не вантажить.
 */
const LOOP = 6;
const W0 = 1920;
const FIRE: readonly [number, number, number][] = [
  [255, 211, 107],
  [255, 122, 127],
  [159, 192, 255],
  [255, 255, 255],
  [255, 226, 140],
];
/** x, y, старт (с), радіус, кольори (індекси FIRE). */
const BURSTS: readonly [number, number, number, number, readonly [number, number]][] = [
  [1240, 260, 0.0, 230, [0, 3]],
  [1640, 330, 0.75, 200, [2, 3]],
  [860, 250, 1.5, 190, [1, 0]],
  [1500, 770, 2.25, 210, [0, 4]],
  [1080, 170, 3.0, 180, [3, 2]],
  [1770, 600, 3.75, 170, [4, 1]],
  [1150, 700, 4.5, 190, [0, 2]],
  [1390, 470, 5.25, 150, [2, 3]],
];
const ROCKET = 0.45;
const LIFE = 2.3;
/** Опір повітря й тяжіння (px кадру 1920 / с²). */
const K = 2.6;
const G = 70;
/** Кадр для `prefers-reduced-motion`: кілька вибухів у розпалі. */
const STILL = 4.0;

function rnd(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Part = {
  ang: number;
  sp: number;
  c: readonly [number, number, number];
  tw: number;
  sz: number;
};
const PARTS: Part[][] = BURSTS.map((b, bi) => {
  const r = rnd(1000 + bi * 77);
  const out: Part[] = [];
  for (let i = 0; i < 120; i++) {
    const ang = (i / 120) * Math.PI * 2 + r() * 0.12;
    const sp = 0.55 + 0.45 * r();
    const c = FIRE[b[4][r() < 0.65 ? 0 : 1]]!;
    out.push({ ang, sp, c, tw: r() * 6.28, sz: 0.8 + r() * 0.7 });
  }
  return out;
});

const pos = (v: number, t: number) => (v * (1 - Math.exp(-K * t))) / K;

function draw(ctx: CanvasRenderingContext2D, cw: number, ch: number, t: number) {
  const sc = cw / W0;
  ctx.clearRect(0, 0, cw, ch);
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  BURSTS.forEach(([x, y, st, R], bi) => {
    const age = (((t - st) % LOOP) + LOOP) % LOOP;
    if (age < ROCKET) {
      // ракета: тонкий слід знизу
      const p = age / ROCKET;
      const e = 1 - (1 - p) ** 2;
      const y0 = y + R * 1.6;
      const yy = y0 + (y - y0) * e;
      const g = ctx.createLinearGradient(x * sc, (yy + 60) * sc, x * sc, yy * sc);
      g.addColorStop(0, 'rgba(255,226,160,0)');
      g.addColorStop(1, `rgba(255,236,190,${0.7 * p})`);
      ctx.strokeStyle = g;
      ctx.lineWidth = 2 * sc;
      ctx.beginPath();
      ctx.moveTo(x * sc, (yy + 60) * sc);
      ctx.lineTo(x * sc, yy * sc);
      ctx.stroke();
      return;
    }
    const a = age - ROCKET;
    if (a > LIFE) return;
    const life = a / LIFE;
    const V = R * K * 1.05; // так, щоб розліт ≈ R
    if (a < 0.18) {
      // спалах
      const fl = 1 - a / 0.18;
      const gr = ctx.createRadialGradient(x * sc, y * sc, 0, x * sc, y * sc, R * 0.55 * sc);
      gr.addColorStop(0, `rgba(255,240,200,${0.28 * fl})`);
      gr.addColorStop(1, 'rgba(255,240,200,0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(x * sc, y * sc, R * 0.55 * sc, 0, 6.283);
      ctx.fill();
    }
    const alpha = (1 - life) ** 1.15;
    for (const p of PARTS[bi]!) {
      const v = V * p.sp;
      const dx = Math.cos(p.ang);
      const dy = Math.sin(p.ang);
      const a0 = Math.max(0, a - 0.16);
      const d1 = pos(v, a);
      const d0 = pos(v, a0);
      const x1 = (x + dx * d1) * sc;
      const y1 = (y + dy * d1 + 0.5 * G * a * a) * sc;
      const x0 = (x + dx * d0) * sc;
      const y0 = (y + dy * d0 + 0.5 * G * a0 * a0) * sc;
      const tw = life > 0.55 ? 0.6 + 0.4 * Math.sin(p.tw + a * 38) : 1;
      const al = alpha * tw;
      const [r, g, b] = p.c;
      ctx.strokeStyle = `rgba(${r},${g},${b},${al * 0.7})`;
      ctx.lineWidth = 2.2 * p.sz * sc * 1.6;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.fillStyle = `rgba(${Math.min(255, r + 40)},${Math.min(255, g + 40)},${Math.min(255, b + 40)},${al})`;
      ctx.beginPath();
      ctx.arc(x1, y1, 2.4 * p.sz * sc * 1.6 * Math.min(1, 0.35 + a / 0.25), 0, 6.283);
      ctx.fill();
    }
  });
  ctx.globalCompositeOperation = 'source-over';
}

/** Запускає салют на `canvas` у межах `host`; повертає прибирання. */
export function startFireworks(canvas: HTMLCanvasElement, host: HTMLElement): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let cw = 0;
  let ch = 0;
  let raf = 0;
  let visible = true;
  const t0 = performance.now();
  const fit = () => {
    const r = host.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cw = Math.max(1, Math.round(r.width * dpr));
    ch = Math.max(1, Math.round(r.height * dpr));
    canvas.width = cw;
    canvas.height = ch;
    if (reduce) draw(ctx, cw, ch, STILL);
  };
  const loop = (n: number) => {
    draw(ctx, cw, ch, ((n - t0) / 1000) % LOOP);
    raf = requestAnimationFrame(loop);
  };
  const run = () => {
    cancelAnimationFrame(raf);
    if (!reduce && visible && !document.hidden) raf = requestAnimationFrame(loop);
  };
  fit();
  const ro = new ResizeObserver(fit);
  ro.observe(host);
  const io = new IntersectionObserver((e) => {
    visible = e[0]?.isIntersecting ?? true;
    run();
  });
  io.observe(host);
  document.addEventListener('visibilitychange', run);
  run();
  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    io.disconnect();
    document.removeEventListener('visibilitychange', run);
  };
}
