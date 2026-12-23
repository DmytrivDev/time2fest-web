/** Minimal RFC 4180 CSV for the invitation import (SPEC-27 AC-10), ring 1 - pure: quotes, commas and line breaks in quotes, CRLF, BOM. */

/** Rows of cells; empty lines are dropped. `null` - an unclosed quote. */
export function parseCsv(text: string): string[][] | null {
  const src = text.replace(/^\ufeff/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    cell = '';
    if (row.some((c) => c.trim() !== '')) rows.push(row);
    row = [];
  };
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i]!;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (src[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') endRow();
    else if (ch !== '\r') cell += ch;
  }
  if (quoted) return null;
  endRow();
  return rows;
}

const csvCell = (v: string): string => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

export const csvLine = (cells: readonly string[]): string => cells.map(csvCell).join(',');
