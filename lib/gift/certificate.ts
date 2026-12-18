/**
 * PDF-сертифікат подарунка (SPEC-26 [Г11]): збирається в браузері покупця — сервер токена в PDF не бачить і нічого не
 * рендерить. A4, нічна гама сайту: логотип, «{ім’я}, привіт!» (без імені — без привітання), «Цей пас - тобі в подарунок»,
 * квиток паса, що дає пас (тексти `pass.perks`), побажання, підпис дарувальника, QR-код і клікабельне посилання
 * (анотація Link). Текст справжній — виділяється й шукається: шрифт Manrope вбудовано підмножиною (`manrope-cert-*.ttf`).
 */
import fontkit from '@pdf-lib/fontkit';
import {
  PDFDocument,
  PDFName,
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
  /** «{name}, привіт!» — `null`, якщо імені друга немає. */
  hello: string | null;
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
  signature: string;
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

/** Квиток паса (як на сайті): основна частина — корал, корінець — жовтий, між ними пунктир. */
function drawTicket(
  page: PDFPage,
  t: CertificateTexts,
  f: { regular: PDFFont; bold: PDFFont },
  cx: number,
  top: number,
): number {
  const w = 330;
  const h = 96;
  const stub = 92;
  const x = cx - w / 2;
  const y = top - h;
  roundRect(page, x, y, w, h, 14, { fill: C.primary });
  roundRect(page, x + w - stub, y, stub, h, 14, { fill: C.highlight });
  page.drawRectangle({ x: x + w - stub, y, width: 14, height: h, color: C.highlight });
  page.drawLine({
    start: { x: x + w - stub, y: y + 8 },
    end: { x: x + w - stub, y: y + h - 8 },
    thickness: 1.2,
    color: C.onHighlight,
    dashArray: [4, 4],
    opacity: 0.5,
  });
  page.drawText(t.ticketBrand, {
    x: x + 20,
    y: y + h - 30,
    size: 10,
    font: f.bold,
    color: C.white,
    opacity: 0.85,
  });
  const nameSize = Math.min(
    24,
    (w - stub - 40) / Math.max(1, f.bold.widthOfTextAtSize(t.ticketName, 1)),
  );
  page.drawText(t.ticketName, {
    x: x + 20,
    y: y + 26,
    size: nameSize,
    font: f.bold,
    color: C.white,
  });
  const sx = x + w - stub / 2;
  page.drawText(t.ticketSeason, {
    x: sx - f.bold.widthOfTextAtSize(t.ticketSeason, 9) / 2,
    y: y + h - 34,
    size: 9,
    font: f.bold,
    color: C.onHighlight,
  });
  page.drawText(t.ticketYear, {
    x: sx - f.bold.widthOfTextAtSize(t.ticketYear, 17) / 2,
    y: y + 30,
    size: 17,
    font: f.bold,
    color: C.onHighlight,
  });
  return y;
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
  const page = pdf.addPage([W, H]);
  const cx = W / 2;
  const inner = W - 2 * 72;

  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: C.bg });
  roundRect(page, 24, 24, W - 48, H - 48, 22, {
    fill: C.surface,
    border: C.border,
    borderWidth: 1,
  });
  // Конфеті в кутах — як на успіху оплати.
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
  for (const [x, y, r, color] of confetti) page.drawCircle({ x, y, size: r, color });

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
  if (t.hello)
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
    top: y - (t.hello ? 6 : 18),
    max: inner,
    color: C.text,
    leading: 38,
  });
  y = drawTicket(page, t, { regular, bold }, cx, y - 22);

  // Що дає пас — жовті крапки, по центру блоком.
  y = centered(page, t.perksTitle.toUpperCase(), {
    font: bold,
    size: 10,
    cx,
    top: y - 22,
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
    y -= 19;
    page.drawCircle({ x: lx + 4, y: y + 4, size: 3, color: C.highlight });
    page.drawText(p, { x: lx + 18, y, size: perkSize, font: regular, color: C.text });
  }

  y = centered(page, t.wish, {
    font: regular,
    size: 13,
    cx,
    top: y - 16,
    max: inner - 30,
    color: C.secondary,
    leading: 19,
  });
  y = centered(page, t.from, {
    font: regular,
    size: 11,
    cx,
    top: y - 20,
    max: inner,
    color: C.muted,
  });
  centered(page, input.signature, {
    font: bold,
    size: 24,
    cx,
    top: y - 2,
    max: inner,
    color: C.highlight,
    leading: 30,
  });

  // Низ: QR-код ліворуч, як отримати й посилання праворуч.
  const boxX = 48;
  const boxY = 44;
  const boxW = W - 96;
  const boxH = 140;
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
