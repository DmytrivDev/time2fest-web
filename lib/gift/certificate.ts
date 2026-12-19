/**
 * PDF-сертифікат подарунка (SPEC-26 [Г11]): збирається в браузері покупця — сервер токена в PDF не бачить і нічого не
 * рендерить. A4, нічна гама сайту на тлі із золотими лініями салюту по краях (`public/gift/cert-bg.jpg`, растр під вектором): логотип,
 * привітання (з ім’ям друга чи без), заголовок, квиток паса, що дає пас (тексти `pass.perks`), побажання, «Від» і підпис
 * дарувальника (без підпису блоку немає), QR-код і клікабельне посилання (анотація Link). Текст справжній — виділяється й шукається: шрифт Manrope вбудовано підмножиною (`manrope-cert-*.ttf`).
 */
import fontkit from '@pdf-lib/fontkit';
import {
  LineCapStyle,
  PDFDocument,
  PDFName,
  appendBezierCurve,
  clip,
  closePath,
  endPath,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  PDFString,
  rgb,
  type PDFFont,
  type PDFPage,
  type RGB,
} from 'pdf-lib';
import qrcode from 'qrcode-generator';
import { LOGO_SHAPES, LOGO_SIZE } from './logoPaths';

export interface CertificateTexts {
  /** «Подарунковий сертифікат» — над заголовком і в назві документа. */
  title: string;
  /** Привітання: з ім’ям друга чи без нього (`helloNoName`). */
  hello: string;
  lead: string;
  ticketBrand: string;
  ticketName: string;
  ticketSeason: string;
  ticketYear: string;
  perksTitle: string;
  perks: readonly string[];
  wish: string;
  from: string;
  howTitle: string;
  how: string;
  once: string;
}

export interface CertificateInput {
  texts: CertificateTexts;
  /** Підпис дарувальника; порожній чи відсутній — без «Від» (власник 2026-12-19). */
  signature?: string | undefined;
  /** Тло картки (JPEG, `public/gift/cert-bg.jpg`); без нього — суцільне. */
  background?: ArrayBuffer | Uint8Array | string | undefined;
  link: string;
  locale: string;
  /** TrueType: байти чи base64. */
  fonts: { regular: ArrayBuffer | Uint8Array | string; bold: ArrayBuffer | Uint8Array | string };
}

const hex = (h: string): RGB =>
  rgb(
    parseInt(h.slice(1, 3), 16) / 255,
    parseInt(h.slice(3, 5), 16) / 255,
    parseInt(h.slice(5, 7), 16) / 255,
  );
const C = {
  bg: hex('#121214'),
  surface: hex('#1A1A1D'),
  raised: hex('#232327'),
  border: hex('#303036'),
  text: hex('#ECECEF'),
  secondary: hex('#B4B4BC'),
  muted: hex('#9C9CA6'),
  primary: hex('#F94A51'),
  highlight: hex('#FCE286'),
  onHighlight: hex('#121214'),
  white: rgb(1, 1, 1),
};

const W = 595.28;
const H = 841.89;

/** Рядки, що вміщаються в `max` пт (переносимо за пробілами; задовге слово — як є). */
export function wrapText(text: string, font: PDFFont, size: number, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && font.widthOfTextAtSize(next, size) > max) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** Текст по центру `cx`; повертає нижній край останнього рядка. */
function centered(
  page: PDFPage,
  text: string,
  o: {
    font: PDFFont;
    size: number;
    cx: number;
    top: number;
    max: number;
    color: RGB;
    leading?: number;
    spacing?: number;
  },
): number {
  const lead = o.leading ?? o.size * 1.3;
  let y = o.top;
  for (const l of wrapText(text, o.font, o.size, o.max)) {
    y -= lead;
    const w =
      o.font.widthOfTextAtSize(l, o.size) + (o.spacing ?? 0) * Math.max(0, [...l].length - 1);
    if (o.spacing) {
      let x = o.cx - w / 2;
      for (const ch of l) {
        page.drawText(ch, { x, y, size: o.size, font: o.font, color: o.color });
        x += o.font.widthOfTextAtSize(ch, o.size) + o.spacing;
      }
    } else page.drawText(l, { x: o.cx - w / 2, y, size: o.size, font: o.font, color: o.color });
  }
  return y;
}

/** Обрізка заокругленим прямокутником (до `popGraphicsState`): ліво, низ, право, верх, радіус. */
function pushRoundClip(
  page: PDFPage,
  l: number,
  bt: number,
  r: number,
  tp: number,
  rad: number,
): void {
  const c = rad * 0.5523;
  page.pushOperators(
    pushGraphicsState(),
    moveTo(l + rad, bt),
    lineTo(r - rad, bt),
    appendBezierCurve(r - rad + c, bt, r, bt + rad - c, r, bt + rad),
    lineTo(r, tp - rad),
    appendBezierCurve(r, tp - rad + c, r - rad + c, tp, r - rad, tp),
    lineTo(l + rad, tp),
    appendBezierCurve(l + rad - c, tp, l, tp - rad + c, l, tp - rad),
    lineTo(l, bt + rad),
    appendBezierCurve(l, bt + rad - c, l + rad - c, bt, l + rad, bt),
    closePath(),
    clip(),
    endPath(),
  );
}

function roundRect(
  page: PDFPage,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  o: { fill?: RGB; border?: RGB; borderWidth?: number; dash?: number[] },
): void {
  const p = `M${r},0 H${w - r} Q${w},0 ${w},${r} V${h - r} Q${w},${h} ${w - r},${h} H${r} Q0,${h} 0,${h - r} V${r} Q0,0 ${r},0 Z`;
  page.drawSvgPath(p, {
    x,
    y: y + h,
    ...(o.fill ? { color: o.fill } : {}),
    ...(o.border ? { borderColor: o.border, borderWidth: o.borderWidth ?? 1 } : {}),
    ...(o.dash ? { borderDashArray: o.dash } : {}),
  });
}

function drawLogo(page: PDFPage, cx: number, top: number, width: number): number {
  const s = width / LOGO_SIZE.w;
  const x0 = cx - width / 2;
  for (const sh of LOGO_SHAPES) {
    if ('c' in sh)
      page.drawCircle({
        x: x0 + sh.c[0] * s,
        y: top - sh.c[1] * s,
        size: sh.c[2] * s,
        color: hex(sh.fill),
      });
    else
      page.drawSvgPath(sh.d, {
        x: x0 + sh.tx * s,
        y: top - sh.ty * s,
        scale: s * sh.k,
        color: hex(sh.fill),
      });
  }
  return top - LOGO_SIZE.h * s;
}

/** QR-код посилання: темні модулі на білому квадраті з полем у 2 модулі. */
function drawQr(page: PDFPage, link: string, x: number, y: number, size: number): void {
  const qr = qrcode(0, 'M');
  qr.addData(link, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 2;
  const m = size / (n + quiet * 2);
  roundRect(page, x, y, size, size, 8, { fill: C.white });
  for (let r = 0; r < n; r++) {
    let run = -1;
    for (let c = 0; c <= n; c++) {
      const dark = c < n && qr.isDark(r, c);
      if (dark && run < 0) run = c;
      if (!dark && run >= 0) {
        page.drawRectangle({
          x: x + (quiet + run) * m,
          y: y + size - (quiet + r + 1) * m,
          width: (c - run) * m + 0.02,
          height: m + 0.02,
          color: C.onHighlight,
        });
        run = -1;
      }
    }
  }
}

function linkAnnot(pdf: PDFDocument, rect: [number, number, number, number], url: string) {
  return pdf.context.register(
    pdf.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: rect,
      Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFString.of(url) },
    }),
  );
}

/** Кольори квитка паса — ті самі, що в `TicketArt` (components/pass/PassPageParts.tsx). */
const TICKET = {
  paper: hex('#EFE7D6'),
  skyTop: hex('#1B2142'),
  skyBottom: hex('#5A3F5E'),
  star: hex('#F2EBDD'),
  city: hex('#2C3454'),
  title: hex('#FCE286'),
  perforation: hex('#B9AE9C'),
  red: hex('#D93A41'),
  season: hex('#2A2620'),
  year: hex('#6A6254'),
  fireworks: [hex('#E8C872'), hex('#E8837F'), hex('#8CC7C2'), hex('#F2EBDD')],
};
/** Будинки міста `[x, y, w, h]` у координатах SVG 320×150 — як у `TicketArt`. */
const CITY: [number, number, number, number][] = [
  [10, 118, 18, 22],
  [30, 110, 12, 30],
  [44, 120, 16, 20],
  [62, 104, 10, 36],
  [74, 116, 20, 24],
  [96, 108, 14, 32],
  [112, 98, 8, 42],
  [122, 114, 18, 26],
  [142, 106, 12, 34],
  [156, 118, 20, 22],
  [178, 110, 12, 30],
  [192, 120, 26, 20],
];

/**
 * Квиток паса — той самий малюнок, що в героя сторінки паса (`TicketArt`, SVG 320×150), перенесений у вектор PDF:
 * кремовий квиток із вирізами, нічне небо (градієнт смугами) у заокругленій рамці, салют, місто, «NEW YEAR PASS»,
 * перфорація, червона зірка й «SEASON 2026/27». Текст — справжній (Manrope).
 */
function drawTicket(
  page: PDFPage,
  t: CertificateTexts,
  f: { regular: PDFFont; bold: PDFFont },
  cx: number,
  top: number,
  width: number,
): number {
  const k = width / 320;
  const x0 = cx - (320 * k) / 2;
  const X = (x: number) => x0 + x * k;
  const Y = (y: number) => top - y * k;
  page.drawSvgPath(
    'M12 0 H218 a12 12 0 0 0 24 0 H308 a12 12 0 0 1 12 12 V138 a12 12 0 0 1 -12 12 H242 a12 12 0 0 0 -24 0 H12 a12 12 0 0 1 -12 -12 V12 a12 12 0 0 1 12 -12 Z',
    { x: x0, y: top, scale: k, color: TICKET.paper },
  );
  // Небо в рамці 208×130 з радіусом 8: обрізка заокругленим прямокутником, у ній — смуги градієнта, зорі, салют, місто.
  const [l, r] = [X(10), X(218)];
  pushRoundClip(page, l, Y(140), r, Y(10), 8 * k);
  const bands = 26;
  for (let i = 0; i < bands; i++) {
    const m = (i + 0.5) / bands;
    const mix = (a: number, b: number) => a + (b - a) * m;
    const a = TICKET.skyTop;
    const b = TICKET.skyBottom;
    page.drawRectangle({
      x: l,
      y: Y(10 + (130 * (i + 1)) / bands) - 0.3,
      width: r - l,
      height: (130 / bands) * k + 0.6,
      color: rgb(mix(a.red, b.red), mix(a.green, b.green), mix(a.blue, b.blue)),
    });
  }
  for (const [sx, sy, sr] of [
    [30, 24, 1],
    [120, 18, 1.1],
    [196, 40, 0.9],
    [60, 70, 0.8],
  ] as const)
    page.drawCircle({ x: X(sx), y: Y(sy), size: sr * k, color: TICKET.star, opacity: 0.7 });
  const fireworks: [number, number, number][] = [
    [60, 52, 0.8],
    [150, 40, 0.65],
    [194, 84, 0.5],
    [108, 22, 0.35],
  ];
  fireworks.forEach(([fx, fy, fs], i) => {
    const color = TICKET.fireworks[i];
    const q = fs * k;
    page.drawCircle({
      x: X(fx),
      y: Y(fy),
      size: 15 * q,
      borderColor: color,
      borderWidth: 13 * q,
      borderDashArray: [1.4 * q, 6.5 * q],
    });
    page.drawCircle({
      x: X(fx),
      y: Y(fy),
      size: 26 * q,
      borderColor: color,
      borderWidth: 2.6 * q,
      borderDashArray: [0.1 * q, 6.7 * q],
      borderLineCap: LineCapStyle.Round,
    });
    page.drawCircle({ x: X(fx), y: Y(fy), size: 2.6 * q, color });
  });
  for (const [bx, by, bw, bh] of CITY)
    page.drawRectangle({
      x: X(bx),
      y: Y(by + bh),
      width: bw * k,
      height: bh * k,
      color: TICKET.city,
    });
  page.pushOperators(popGraphicsState());

  const spaced = (
    text: string,
    x: number,
    y: number,
    size: number,
    font: PDFFont,
    color: RGB,
    spacing: number,
    opacity = 1,
  ) => {
    let at = x;
    for (const ch of text) {
      page.drawText(ch, { x: at, y, size, font, color, opacity });
      at += font.widthOfTextAtSize(ch, size) + spacing;
    }
  };
  spaced(t.ticketBrand, X(24), Y(40), 9 * k, f.bold, TICKET.star, 1.6 * k, 0.85);
  const titleSize = Math.min(
    17 * k,
    (190 * k) / Math.max(1, f.bold.widthOfTextAtSize(t.ticketName, 1)),
  );
  page.drawText(t.ticketName, {
    x: X(24),
    y: Y(132),
    size: titleSize,
    font: f.bold,
    color: TICKET.title,
  });
  page.drawLine({
    start: { x: X(230), y: Y(18) },
    end: { x: X(230), y: Y(132) },
    thickness: 1.6 * k,
    color: TICKET.perforation,
    dashArray: [3 * k, 4 * k],
  });
  page.drawSvgPath(
    'M275 44 l5.5 12 l13 1.5 l-9.8 8.8 l2.8 12.8 l-11.5 -6.6 l-11.5 6.6 l2.8 -12.8 l-9.8 -8.8 l13 -1.5 Z',
    { x: x0, y: top, scale: k, color: TICKET.red },
  );
  const seasonSize = Math.min(
    11 * k,
    (76 * k) /
      Math.max(1, f.bold.widthOfTextAtSize(t.ticketSeason, 1) + 0.1 * [...t.ticketSeason].length),
  );
  const seasonW =
    f.bold.widthOfTextAtSize(t.ticketSeason, seasonSize) +
    k * Math.max(0, [...t.ticketSeason].length - 1);
  spaced(t.ticketSeason, X(275) - seasonW / 2, Y(102), seasonSize, f.bold, TICKET.season, k);
  page.drawText(t.ticketYear, {
    x: X(275) - f.regular.widthOfTextAtSize(t.ticketYear, 9 * k) / 2,
    y: Y(118),
    size: 9 * k,
    font: f.regular,
    color: TICKET.year,
  });
  return Y(150);
}

export async function buildCertificate(input: CertificateInput): Promise<Uint8Array> {
  const { texts: t } = input;
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const regular = await pdf.embedFont(input.fonts.regular, { subset: true });
  const bold = await pdf.embedFont(input.fonts.bold, { subset: true });
  pdf.setTitle(`Time2Fest - ${t.title}`);
  pdf.setLanguage(input.locale);
  pdf.setCreator('time2fest.com');
  pdf.setProducer('time2fest.com');
  const bg = input.background ? await pdf.embedJpg(input.background) : null;
  const signature = input.signature?.trim() || null;
  const cx = W / 2;
  const inner = W - 2 * 72;
  // Верх сторінки до «Від» включно; повертає базову лінію «Від».
  const drawTop = (page: PDFPage, ticketW: number): number => {
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: C.bg });
    // Картка: тло із золотим салютом по краях (растр), поверх - рамка й увесь вектор.
    if (bg) {
      pushRoundClip(page, 24, 24, W - 24, H - 24, 22);
      page.drawImage(bg, { x: 24, y: 24, width: W - 48, height: H - 48 });
      page.pushOperators(popGraphicsState());
      roundRect(page, 24, 24, W - 48, H - 48, 22, { border: C.border, borderWidth: 1 });
    } else
      roundRect(page, 24, 24, W - 48, H - 48, 22, {
        fill: C.surface,
        border: C.border,
        borderWidth: 1,
      });
    // Конфеті в кутах — як на успіху оплати (лише без тла).
    const confetti: [number, number, number, RGB][] = [
      [70, H - 70, 3, C.highlight],
      [96, H - 92, 2, C.primary],
      [W - 80, H - 76, 3, C.primary],
      [W - 104, H - 58, 2, C.highlight],
      [64, 150, 2.5, C.primary],
      [W - 66, 170, 2.5, C.highlight],
      [W - 90, 120, 2, C.text],
      [92, 112, 2, C.highlight],
    ];
    // З тлом салюту (своє золото й іскри) конфеті не малюємо.
    if (!bg) for (const [x, y, r, color] of confetti) page.drawCircle({ x, y, size: r, color });

    let y = drawLogo(page, cx, H - 62, 190);
    y = centered(page, t.title.toUpperCase(), {
      font: bold,
      size: 10.5,
      cx,
      top: y - 22,
      max: inner,
      color: C.highlight,
      spacing: 1.4,
    });
    y = centered(page, t.hello, {
      font: regular,
      size: 19,
      cx,
      top: y - 18,
      max: inner,
      color: C.secondary,
    });
    y = centered(page, t.lead, {
      font: bold,
      size: 31,
      cx,
      top: y - 6,
      max: inner,
      color: C.text,
      leading: 38,
    });
    y = drawTicket(page, t, { regular, bold }, cx, y - 16, ticketW);

    // Що дає пас — жовті крапки, по центру блоком.
    y = centered(page, t.perksTitle.toUpperCase(), {
      font: bold,
      size: 10,
      cx,
      top: y - 18,
      max: inner,
      color: C.muted,
      spacing: 1.2,
    });
    const perkSize = 12.5;
    const listW = Math.min(
      inner,
      Math.max(...t.perks.map((p) => regular.widthOfTextAtSize(p, perkSize))) + 18,
    );
    const lx = cx - listW / 2;
    y -= 6;
    for (const p of t.perks) {
      y -= 18;
      page.drawCircle({ x: lx + 4, y: y + 4, size: 3, color: C.highlight });
      page.drawText(p, { x: lx + 18, y, size: perkSize, font: regular, color: C.text });
    }

    y = centered(page, t.wish, {
      font: regular,
      size: 13,
      cx,
      top: y - 14,
      max: inner - 30,
      color: C.secondary,
      leading: 19,
    });
    if (signature)
      y = centered(page, t.from, {
        font: regular,
        size: 11,
        cx,
        top: y - 16,
        max: inner,
        color: C.muted,
      });
    return y;
  };
  // Підпис має вміститися над блоком QR. Довге ім’я, заголовок у 2 рядки й довге побажання (fr, es) - квиток менший:
  // верх пробно складається на тимчасовій сторінці, яку одразу прибираємо.
  const sigRoom = (y: number) => y - 2 - (44 + 140 + 12);
  const sigFits = (y: number, size: number) =>
    (signature ? wrapText(signature, bold, size, inner).length * size * 1.25 : 0) <= sigRoom(y);
  let ticketW = 272;
  for (const w of [272, 236, 200]) {
    ticketW = w;
    const probe = pdf.addPage([W, H]);
    const fits = sigFits(drawTop(probe, w), 20);
    pdf.removePage(pdf.getPageCount() - 1);
    if (fits) break;
  }
  const page = pdf.addPage([W, H]);
  const y = drawTop(page, ticketW);
  // Низ: QR-код ліворуч, як отримати й посилання праворуч.
  const boxX = 48;
  const boxY = 44;
  const boxW = W - 96;
  const boxH = 140;
  // Підпис над блоком QR: довгий (2 рядки) чи довге побажання - дрібніше, щоб не залізти на блок.
  const sig = [24, 20, 17, 14].find((size) => sigFits(y, size)) ?? 14;
  if (signature)
    centered(page, signature, {
      font: bold,
      size: sig,
      cx,
      top: y - 2,
      max: inner,
      color: C.highlight,
      leading: sig * 1.25,
    });
  roundRect(page, boxX, boxY, boxW, boxH, 16, { fill: C.raised });
  const qrSize = 112;
  const qrX = boxX + 16;
  const qrY = boxY + (boxH - qrSize) / 2;
  drawQr(page, input.link, qrX, qrY, qrSize);
  const tx = qrX + qrSize + 20;
  const tw = boxX + boxW - 18 - tx;
  let ty = boxY + boxH - 20;
  page.drawText(t.howTitle, { x: tx, y: ty - 10, size: 13, font: bold, color: C.text });
  ty -= 16;
  for (const l of wrapText(t.how, regular, 10, tw)) {
    ty -= 14;
    page.drawText(l, { x: tx, y: ty, size: 10, font: regular, color: C.secondary });
  }
  // Посилання — підкреслене, переноситься посимвольно (токен без пробілів).
  const linkSize = 8.6;
  const linkLines: string[] = [];
  let cur = '';
  for (const ch of input.link) {
    if (cur && bold.widthOfTextAtSize(cur + ch, linkSize) > tw) {
      linkLines.push(cur);
      cur = ch;
    } else cur += ch;
  }
  if (cur) linkLines.push(cur);
  ty -= 6;
  const annots = [linkAnnot(pdf, [qrX, qrY, qrX + qrSize, qrY + qrSize], input.link)];
  for (const l of linkLines) {
    ty -= 12;
    const lw = bold.widthOfTextAtSize(l, linkSize);
    page.drawText(l, { x: tx, y: ty, size: linkSize, font: bold, color: C.highlight });
    page.drawLine({
      start: { x: tx, y: ty - 1.6 },
      end: { x: tx + lw, y: ty - 1.6 },
      thickness: 0.6,
      color: C.highlight,
    });
    annots.push(linkAnnot(pdf, [tx, ty - 3, tx + lw, ty + linkSize], input.link));
  }
  page.drawText(t.once, { x: tx, y: ty - 18, size: 9.5, font: regular, color: C.muted });
  page.node.set(PDFName.of('Annots'), pdf.context.obj(annots));

  return pdf.save();
}

/** Шрифти сертифіката з `public/brand/fonts` (той самий origin; `base` — префікс шляху збірки). */
export async function loadCertificateFonts(base = ''): Promise<CertificateInput['fonts']> {
  const get = async (w: number) => {
    const res = await fetch(`${base}/brand/fonts/manrope-cert-${w}.ttf`);
    if (!res.ok) throw new Error(`font ${w}: ${res.status}`);
    return res.arrayBuffer();
  };
  const [regular, bold] = await Promise.all([get(500), get(800)]);
  return { regular, bold };
}

/** Тло сертифіката (`public/gift/cert-bg.jpg`, ~36 КБ); не завантажилось - сертифікат без нього. */
export async function loadCertificateBackground(base = ''): Promise<ArrayBuffer | undefined> {
  try {
    const res = await fetch(`${base}/gift/cert-bg.jpg`);
    return res.ok ? await res.arrayBuffer() : undefined;
  } catch {
    return undefined;
  }
}

/** Зберегти PDF файлом (посилання з `download`). */
export function savePdf(bytes: Uint8Array, fileName: string): void {
  const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
