/**
 * Ефекти погоди на сценах (власник 2026-12-25): хмари, туман, дощ, сильний дощ, гроза, мокрий сніг, сніг, сильний сніг.
 * Сонячно, ясно й мінлива хмарність - без ефекту. Малюється на одному полотні поверх ілюстрації й під текстом сцени.
 * Блискавка - не частіше разу на 6 с і м'яка: без миготіння.
 */
import type { WeatherKind } from './kinds';

interface Recipe {
  /** Щільність хмар угорі, 0…1. */
  cloud: number;
  /** Щільність туману, 0…1. */
  fog: number;
  /** Крапель і сніжинок на сцену 900×500. */
  rain: number;
  snow: number;
  /** Швидкість і довжина опадів. */
  force: number;
  /** Нахил від вітру, частка швидкості. */
  wind: number;
  bolts?: true;
}

const RECIPES: Partial<Record<WeatherKind, Recipe>> = {
  cloud: { cloud: 1, fog: 0, rain: 0, snow: 0, force: 1, wind: 0 },
  fog: { cloud: 0, fog: 1, rain: 0, snow: 0, force: 1, wind: 0 },
  rain: { cloud: 0.7, fog: 0, rain: 130, snow: 0, force: 1, wind: 0.1 },
  'heavy-rain': { cloud: 0.95, fog: 0.25, rain: 420, snow: 0, force: 1.35, wind: 0.22 },
  thunder: { cloud: 1, fog: 0.15, rain: 320, snow: 0, force: 1.25, wind: 0.18, bolts: true },
  sleet: { cloud: 0.75, fog: 0, rain: 120, snow: 90, force: 1, wind: 0.12 },
  snow: { cloud: 0.55, fog: 0, rain: 0, snow: 130, force: 1, wind: 0.12 },
  'heavy-snow': { cloud: 0.7, fog: 0.45, rain: 0, snow: 620, force: 2.1, wind: 0.4 },
};

export const weatherFx = (kind: WeatherKind): Recipe | null => RECIPES[kind] ?? null;

interface Puff {
  x: number;
  y: number;
  w: number;
  h: number;
  v: number;
  a: number;
  sprite: number;
}
interface Bit {
  x: number;
  y: number;
  /** Глибина 0…1: ближчі - більші, швидші, яскравіші. */
  z: number;
  p: number;
}
interface Bolt {
  at: number;
  lines: [number, number][][];
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

function sprite(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (g) draw(g);
  return c;
}

function blob(g: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: string, a: number) {
  const f = g.createRadialGradient(x, y, 0, x, y, r);
  f.addColorStop(0, `rgb(${rgb} / ${a})`);
  f.addColorStop(0.55, `rgb(${rgb} / ${a * 0.55})`);
  f.addColorStop(1, `rgb(${rgb} / 0)`);
  g.fillStyle = f;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

/** Хмара: темний низ і світліший верх із м'яких клубів. */
const cloudSprite = () =>
  sprite(640, 260, (g) => {
    g.scale(1, 0.62);
    const puff = (n: number, y: number, r: [number, number], rgb: string, a: number) => {
      for (let i = 0; i < n; i++) {
        const x = (Math.random() + Math.random()) / 2; // до середини густіше, краї тануть
        const edge = 1 - Math.abs(x - 0.5) * 1.3;
        blob(g, 110 + x * 420, y + rnd(-46, 46) * edge, rnd(...r) * (0.55 + 0.45 * edge), rgb, a);
      }
    };
    puff(60, 236, [70, 110], '58 66 96', 0.2);
    puff(44, 186, [44, 88], '122 132 168', 0.16);
    puff(26, 156, [26, 56], '176 186 216', 0.14);
  });

const fogSprite = () =>
  sprite(512, 160, (g) => {
    g.scale(1, 0.42);
    for (let i = 0; i < 18; i++) {
      const u = Math.random();
      blob(g, 100 + u * 312, 190 + rnd(-50, 50), rnd(60, 100), '206 214 232', 0.2);
    }
  });

const flakeSprite = () => sprite(32, 32, (g) => blob(g, 16, 16, 16, '255 255 255', 1));

function makeBolt(w: number, h: number, at: number): Bolt {
  const lines: [number, number][][] = [];
  const walk = (x: number, y: number, end: number, step: number, branch: boolean) => {
    const line: [number, number][] = [[x, y]];
    while (y < end) {
      y += rnd(0.5, 1.2) * step;
      x += rnd(-0.9, 0.9) * step;
      line.push([x, y]);
      if (branch && Math.random() < 0.22) walk(x, y, Math.min(end, y + rnd(2, 5) * step), step * 0.7, false);
    }
    lines.push(line);
  };
  walk(rnd(0.5, 0.94) * w, h * 0.04, h * rnd(0.42, 0.58), h * 0.045, true);
  return { at, lines };
}

/** Запускає ефект на полотні; повертає зупинку. Поза екраном і у фоновій вкладці не малює, на слабкому пристрої розріджується. */
export function runWeatherFx(canvas: HTMLCanvasElement, kind: WeatherKind): () => void {
  const recipe = weatherFx(kind);
  const g = canvas.getContext('2d');
  if (!recipe || !g) return () => undefined;
  const clouds = recipe.cloud ? [cloudSprite(), cloudSprite(), cloudSprite()] : [];
  const fogs = recipe.fog ? [fogSprite(), fogSprite()] : [];
  const flake = recipe.snow ? flakeSprite() : null;

  let W = 0;
  let H = 0;
  let u = 1;
  let sky: Puff[] = [];
  let mist: Puff[] = [];
  let drops: Bit[] = [];
  let flakes: Bit[] = [];
  let quality = 1;

  const bits = (n: number): Bit[] => {
    const count = Math.round(n * clamp((W * H) / 450_000, 0.32, 2) * quality);
    return Array.from({ length: count }, () => ({ x: Math.random() * W, y: Math.random() * H, z: Math.random(), p: rnd(0, 6.28) }));
  };
  const seed = () => {
    drops = bits(recipe.rain);
    flakes = bits(recipe.snow);
    const n = clamp(Math.round(W / 170), 5, 10);
    sky = clouds.length
      ? Array.from({ length: n }, (_, i) => {
          const w = rnd(0.5, 0.82) * Math.max(W, H * 1.2);
          return { x: ((i + rnd(0, 0.6)) / n) * (W + w) - w, y: rnd(-0.2, 0) * H, w, h: Math.min(w * 0.4, H * 0.5), v: rnd(5, 12) * u, a: rnd(0.75, 1) * recipe.cloud, sprite: i % 3 };
        })
      : [];
    mist = fogs.length
      ? Array.from({ length: 12 }, (_, i) => {
          const w = rnd(0.7, 1.15) * Math.max(W, H);
          const d = i / 11; // далі - вище й тонше
          return { x: rnd(-w, W), y: (0.34 + d * 0.52) * H, w, h: H * rnd(0.26, 0.4), v: (i % 2 ? 1 : -1) * rnd(8, 20) * u, a: (0.4 + d * 0.5) * recipe.fog, sprite: i % 2 };
        })
      : [];
  };
  const resize = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h || (w === W && h === H)) return;
    W = w;
    H = h;
    u = clamp(H / 500, 0.6, 1.9);
    const scale = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(2_100_000 / (W * H)));
    canvas.width = Math.round(W * scale);
    canvas.height = Math.round(H * scale);
    g.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
    seed();
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  const drift = (list: Puff[], art: HTMLCanvasElement[], dt: number, fade: number) => {
    for (const p of list) {
      p.x += p.v * dt;
      if (p.v > 0 && p.x > W) p.x = -p.w;
      if (p.v < 0 && p.x < -p.w) p.x = W;
      g.globalAlpha = clamp(p.a * fade, 0, 1);
      g.drawImage(art[p.sprite]!, p.x, p.y, p.w, p.h);
    }
    g.globalAlpha = 1;
  };

  /** Затягнуте небо: зорі й сяйво вгорі тьмяніють. */
  const overcast = (fade: number) => {
    const f = g.createLinearGradient(0, 0, 0, H * 0.62);
    f.addColorStop(0, `rgb(62 70 100 / ${0.55 * recipe.cloud * fade})`);
    f.addColorStop(1, 'rgb(62 70 100 / 0)');
    g.fillStyle = f;
    g.fillRect(0, 0, W, H * 0.62);
  };

  /** Краплі трьома шарами глибини: один шлях на шар. */
  const rain = (dt: number, fade: number) => {
    const { force, wind } = recipe;
    g.lineCap = 'round';
    for (let layer = 0; layer < 3; layer++) {
      g.beginPath();
      for (const b of drops) {
        if (Math.min(2, Math.floor(b.z * 3)) !== layer) continue;
        const v = (620 + 620 * b.z) * force * u;
        b.y += v * dt;
        b.x -= v * wind * dt;
        const len = (11 + 19 * b.z) * force * u;
        if (b.y - len > H) {
          b.y = -rnd(0, 60);
          b.x = Math.random() * (W + H * wind);
        }
        g.moveTo(b.x, b.y);
        g.lineTo(b.x + len * wind, b.y - len);
      }
      g.strokeStyle = `rgb(190 214 255 / ${(0.24 + layer * 0.14) * fade})`;
      g.lineWidth = (0.8 + layer * 0.45) * Math.max(1, u * 0.9);
      g.stroke();
    }
  };

  const snow = (t: number, dt: number, fade: number) => {
    if (!flake) return;
    const { force, wind } = recipe;
    for (const b of flakes) {
      const v = (34 + 62 * b.z) * force * u;
      b.y += v * dt;
      b.x += (-v * wind + Math.sin(t * 0.9 + b.p) * (9 + 12 * b.z) * u) * dt;
      const r = (1.6 + 4 * b.z * b.z) * (force > 1.5 ? 1.35 : 1) * u;
      if (b.y - r > H) {
        b.y = -r;
        b.x = Math.random() * (W + H * wind);
      }
      if (b.x < -r) b.x = W + r;
      g.globalAlpha = (0.5 + 0.5 * b.z) * fade;
      g.drawImage(flake, b.x - r, b.y - r, r * 2, r * 2);
    }
    g.globalAlpha = 1;
  };

  let bolt: Bolt | null = null;
  let nextBolt = rnd(1.5, 3);
  const lightning = (t: number) => {
    if (t >= nextBolt) {
      bolt = makeBolt(W, H, t);
      nextBolt = t + rnd(6, 12);
    }
    if (!bolt) return;
    const age = t - bolt.at;
    if (age > 0.9) {
      bolt = null;
      return;
    }
    const k = Math.exp(-age / 0.22);
    g.fillStyle = `rgb(176 190 255 / ${0.22 * k})`;
    g.fillRect(0, 0, W, H);
    g.lineJoin = 'round';
    for (const [width, alpha] of [[9, 0.16], [4, 0.35], [1.6, 0.95]] as const) {
      g.strokeStyle = `rgb(226 232 255 / ${alpha * k})`;
      g.lineWidth = width * u;
      g.beginPath();
      for (const line of bolt.lines) line.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    }
  };

  let raf = 0;
  let last = 0;
  let t = 0;
  let slow = 0;
  let frames = 0;
  const calm = !recipe.rain && !recipe.snow;
  const frame = (ms: number) => {
    raf = requestAnimationFrame(frame);
    const gap = last ? ms - last : 16;
    // Хмари й туман повзуть: 30 кадрів досить.
    if (calm && last && gap < 30) return;
    last = ms;
    const dt = Math.min(gap, 60) / 1000;
    t += dt;
    if (++frames > 20 && gap > 34 && !calm) slow++;
    if (frames >= 90) {
      if (slow > 45 && quality > 0.3) {
        quality *= 0.5;
        drops = drops.slice(0, Math.ceil(drops.length / 2));
        flakes = flakes.slice(0, Math.ceil(flakes.length / 2));
      }
      frames = 0;
      slow = 0;
    }
    const fade = Math.min(1, t / 1.2);
    g.clearRect(0, 0, W, H);
    if (sky.length) overcast(fade);
    if (recipe.bolts) lightning(t);
    drift(sky, clouds, dt, fade);
    if (mist.length) {
      const veil = g.createLinearGradient(0, H * 0.2, 0, H);
      veil.addColorStop(0, 'rgb(196 206 228 / 0)');
      veil.addColorStop(1, `rgb(196 206 228 / ${(0.26 + 0.05 * Math.sin(t * 0.4)) * recipe.fog * fade})`);
      g.fillStyle = veil;
      g.fillRect(0, 0, W, H);
      drift(mist, fogs, dt, fade);
    }
    if (drops.length) rain(dt, fade);
    if (flakes.length) snow(t, dt, fade);
  };

  let visible = true;
  const sync = () => {
    const run = visible && !document.hidden;
    if (run && !raf) {
      last = 0;
      raf = requestAnimationFrame(frame);
    } else if (!run && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
  const io = new IntersectionObserver((e) => {
    visible = e.at(-1)?.isIntersecting ?? true;
    sync();
  });
  io.observe(canvas);
  document.addEventListener('visibilitychange', sync);
  sync();
  return () => {
    cancelAnimationFrame(raf);
    raf = 0;
    ro.disconnect();
    io.disconnect();
    document.removeEventListener('visibilitychange', sync);
  };
}
