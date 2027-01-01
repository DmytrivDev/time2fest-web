/** Файли «Моїх подарунків»: архів без стиснення (PNG і PDF уже стиснені), подія календаря, збереження. */

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** ZIP методом «store»; назви файлів - латиницею. */
export function zipStore(files: readonly { name: string; bytes: Uint8Array<ArrayBuffer> }[]): Blob {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  // 1 січня 2027, 00:00 - дата в архіві.
  const DATE = ((2027 - 1980) << 9) | (1 << 5) | 1;
  for (const f of files) {
    const name = new TextEncoder().encode(f.name);
    const head = (sig: number, extra: number) => {
      const v = new DataView(new ArrayBuffer(extra + name.length));
      v.setUint32(0, sig, true);
      return v;
    };
    const fields = (v: DataView, at: number) => {
      v.setUint16(at, 20, true);
      v.setUint16(at + 8, DATE, true);
      v.setUint32(at + 10, crc32(f.bytes), true);
      v.setUint32(at + 14, f.bytes.length, true);
      v.setUint32(at + 18, f.bytes.length, true);
      v.setUint16(at + 22, name.length, true);
    };
    const local = head(0x04034b50, 30);
    fields(local, 4);
    const l = new Uint8Array(local.buffer as ArrayBuffer);
    l.set(name, 30);
    const dir = head(0x02014b50, 46);
    dir.setUint16(4, 20, true);
    fields(dir, 6);
    dir.setUint32(42, offset, true);
    const d = new Uint8Array(dir.buffer as ArrayBuffer);
    d.set(name, 46);
    parts.push(l, f.bytes);
    central.push(d);
    offset += l.length + f.bytes.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer as ArrayBuffer], { type: 'application/zip' });
}

/** Подія на 31 грудня 2027, весь день, з нагадуванням за добу. */
export function nextYearIcs(title: string, text: string, url: string): string {
  const esc = (v: string) => v.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  // RFC 5545: рядок не довший за 75 байтів; продовження - з пробілу.
  const fold = (line: string) => {
    const out: string[] = [];
    let cur = '';
    let n = 0;
    for (const ch of line) {
      const b = new TextEncoder().encode(ch).length;
      if (n + b > 73) {
        out.push(cur);
        cur = ' ';
        n = 1;
      }
      cur += ch;
      n += b;
    }
    return [...out, cur].join('\r\n');
  };
  return (
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Time2Fest//New Year Pass//EN',
      'BEGIN:VEVENT',
      'UID:new-year-2027-28@time2fest.com',
      'DTSTAMP:20270101T000000Z',
      'DTSTART;VALUE=DATE:20271231',
      'DTEND;VALUE=DATE:20280101',
      `SUMMARY:${esc(title)}`,
      `DESCRIPTION:${esc(text)}`,
      `URL:${url}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${esc(title)}`,
      'TRIGGER:-P1D',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR',
    ]
      .map(fold)
      .join('\r\n') + '\r\n'
  );
}

export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
