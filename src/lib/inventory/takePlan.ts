import { BEFORE_IN_ROUTE, COTS_DEFAULT_STATUS, COTS_IN_STOCK, COTS_RELEASED, cotsStatusOf } from "@/config/cots";
import type { ItemUsage } from "./usage";

// Take (Harel, 2026-12-27): what taking an item for a system does to that system's BOM. Plain maths; the
// saving is in take.ts.

// `byTake`: a line Take made itself, of what was taken before.
export type TakeLine = { id: string; quantity: number; designState: string | null; byTake: boolean };
export type TakePlan = {
  fill: string[]; // the BOM's own lines for the item that are now In Stock
  grow: string | null; // the line of what was taken before, which grows by `rest`
  rest: number; // taken on top of what the BOM asks for: on a line of its own
  counted: number; // part of a line that needs more: the BOM counts these already
  // Of `rest`, how many may be the very units the BOM's own lines already count: they arrived (or are on
  // their way) and nobody had taken them yet. Take asks (2026-12-28); a second line for them doubled the
  // need, and the shortage that made was ordered.
  already: number;
  shelved: number; // of `already`, those In Stock: the count has them held by this system
};

// Still to be bought or fetched. A card on its way (In Route, Arrived) is left alone: its order arrives.
const WAITING = new Set<string>([COTS_DEFAULT_STATUS, COTS_RELEASED, ...BEFORE_IN_ROUTE]);

// The lines the BOM already has for the item are filled first, whole lines only: a line is In Stock
// or it isn't. When one still needs more than what's left, its need already keeps those units, so
// adding them again would count (and order) them twice.
// `own`: the member's answer when some may be there already: "same" are those, "extra" more on top.
export function planTake(lines: TakeLine[], count: number, own?: "same" | "extra"): TakePlan {
  let rest = count;
  const fill: string[] = [];
  const waiting = lines.filter((l) => l.quantity > 0 && WAITING.has(cotsStatusOf(l.designState))).sort((a, b) => b.quantity - a.quantity);
  for (const l of waiting) {
    if (l.quantity > rest) continue;
    fill.push(l.id);
    rest -= l.quantity;
  }
  if (rest && fill.length < waiting.length) return { fill, grow: null, rest: 0, counted: rest, already: 0, shelved: 0 };
  const units = (of: TakeLine[]) => of.reduce((n, l) => n + l.quantity, 0);
  const theirs = lines.filter((l) => !l.byTake && !WAITING.has(cotsStatusOf(l.designState)));
  const already = Math.min(rest, units(theirs));
  const shelved = Math.min(already, units(theirs.filter((l) => cotsStatusOf(l.designState) === COTS_IN_STOCK)));
  if (own === "same") rest -= already;
  const grow = rest ? (lines.find((l) => l.byTake && cotsStatusOf(l.designState) === COTS_IN_STOCK)?.id ?? null) : null;
  return { fill, grow, rest, counted: 0, already, shelved };
}

// How many of the item's count systems already hold (their In Stock parts): the count keeps them
// (lib/inventory/usage.ts), so the shelf has that many less.
export const heldBySystems = (usage: Pick<ItemUsage, "parts"> | null | undefined) => (usage?.parts ?? []).reduce((n, p) => n + (p.status === COTS_IN_STOCK ? p.quantity : 0), 0);
export const leftOnShelf = (item: { inStock: number; usage?: Pick<ItemUsage, "parts"> | null }) => Math.max(0, Math.floor(item.inStock) - heldBySystems(item.usage));
