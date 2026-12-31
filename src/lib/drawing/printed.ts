// What a printed sheet says beyond the drawing itself: whether it's out of date (outdated.ts judges
// it) and, for a factory's pack, the amount the pack ships. Pure, and safe for the browser.

import type { TitleBlock } from "./types";

// What the sheet prints over its frame, in red, for whoever cuts from it: out of date first, then the
// sizes a new shape put in doubt (look.ts). `oldViews`: only a view added to it is older.
export const OUT_OF_DATE = "Out of date: the part changed since this drawing";
export const OLD_VIEW = "Out of date: a view on it shows an older part";
export function sheetWarning(look: string | undefined, d: { outdated: boolean; oldViews?: boolean }): string | undefined {
  const old = d.outdated ? (d.oldViews ? OLD_VIEW : OUT_OF_DATE) : undefined;
  return [old, look].filter(Boolean).join(" · ") || undefined;
}

// A sheet printed for a factory's pack says the amount the pack ships, the same number as its file's
// "_qty" (amountsToMake in qa/qa.ts): a spare copy's drawing is its part's, and a part made again after
// QA ships only the pieces that failed.
export const packTitle = (title: TitleBlock, quantity: number): TitleBlock => ({ ...title, quantity });
