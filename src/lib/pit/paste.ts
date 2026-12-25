// "Paste from a sheet" (plan/pit-page.md): the name and quantity columns copied out of the team's old
// Drive list, one line per row. Pure.

export type PastedLine = { name: string; amount: string | null };

export const MAX_PASTE = 300;
const NAME_MAX = 200;
const AMOUNT_MAX = 60;

// Google Sheets copies its tick boxes as TRUE / FALSE: never a quantity.
const TICK = /^(true|false)$/i;

export function parsePaste(text: string): PastedLine[] {
  const out: PastedLine[] = [];
  for (const row of text.split(/\r\n|\r|\n/)) {
    const cells = row.split("\t").map((c) => c.trim());
    const at = cells.findIndex((c) => c && !TICK.test(c));
    if (at < 0) continue;
    const next = cells[at + 1] ?? "";
    out.push({ name: cells[at].slice(0, NAME_MAX), amount: next && !TICK.test(next) ? next.slice(0, AMOUNT_MAX) : null });
    if (out.length === MAX_PASTE) break;
  }
  return out;
}
