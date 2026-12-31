import { BEFORE_IN_ROUTE, COTS_DEFAULT_STATUS, COTS_IN_STOCK, COTS_RELEASED, cotsStatusOf } from "@/config/cots";
import { heldBy, type ItemUsage } from "./usage";

// Take (Harel, 2026-12-27): what taking an item for a system does to that system's BOM. Plain maths; the
// saving is in take.ts.

// `byTake`: a line Take made itself, of what was taken before. `taken`: units already taken for a line
// that waits for more.
export type TakeLine = { id: string; quantity: number; designState: string | null; byTake: boolean; taken?: number };
export type TakePlan = {
  fill: string[]; // the BOM's own lines for the item that are now In Stock
  grow: string | null; // the line of what was taken before, which grows by `rest`
  rest: number; // taken on top of what the BOM asks for: on a line of its own
  counted: number; // part of a line that needs more: the BOM counts these already
  part: string | null; // that line, which remembers them ("4/8 taken", Harel 2026-12-29)
  // Of `rest`, how many may be the very units the BOM's own lines already count: they arrived (or are on
  // their way) and nobody had taken them yet. Take asks (2026-12-28); a second line for them doubled the
  // need, and the shortage that made was ordered.
  already: number;
  shelved: number; // of `already`, those In Stock: the count has them held by this system
};

// Still to be bought or fetched. A card on its way (In Route, Arrived) is left alone: its order arrives.
const WAITING = new Set<string>([COTS_DEFAULT_STATUS, COTS_RELEASED, ...BEFORE_IN_ROUTE]);

// The lines the BOM already has for the item are filled first, whole lines only: a line is In Stock
// or it isn't, and one that took some before needs only the rest. When one still needs more than what's
// left, they go on it as taken: a line of their own would count (and order) them twice.
// `own`: the member's answer when some may be there already: "same" are those, "extra" more on top.
export function planTake(lines: TakeLine[], count: number, own?: "same" | "extra"): TakePlan {
  let rest = count;
  const fill: string[] = [];
  const open = (l: TakeLine) => Math.max(l.quantity - (l.taken ?? 0), 0);
  const waiting = lines.filter((l) => l.quantity > 0 && WAITING.has(cotsStatusOf(l.designState))).sort((a, b) => open(b) - open(a));
  for (const l of waiting) {
    if (open(l) > rest) continue;
    fill.push(l.id);
    rest -= open(l);
  }
  // The one some were taken for already, else the biggest.
  const unfilled = waiting.filter((l) => !fill.includes(l.id));
  if (rest && unfilled.length) return { fill, grow: null, rest: 0, counted: rest, part: (unfilled.find((l) => l.taken) ?? unfilled[0]).id, already: 0, shelved: 0 };
  const units = (of: TakeLine[]) => of.reduce((n, l) => n + l.quantity, 0);
  const theirs = lines.filter((l) => !l.byTake && !WAITING.has(cotsStatusOf(l.designState)));
  const already = Math.min(rest, units(theirs));
  const shelved = Math.min(already, units(theirs.filter((l) => cotsStatusOf(l.designState) === COTS_IN_STOCK)));
  if (own === "same") rest -= already;
  const grow = rest ? (lines.find((l) => l.byTake && cotsStatusOf(l.designState) === COTS_IN_STOCK)?.id ?? null) : null;
  return { fill, grow, rest, counted: 0, part: null, already, shelved };
}

// "I took those": the units the BOM's own In Stock lines have, which stayed in the drawer until now. The
// lines remember them as taken, so a count of the drawer doesn't look for them there (Harel, 2026-12-31).
export function takenOfTheirs(lines: TakeLine[], shelved: number): { id: string; n: number }[] {
  let rest = shelved;
  return lines.flatMap((l) => {
    if (l.byTake || cotsStatusOf(l.designState) !== COTS_IN_STOCK) return [];
    const n = Math.min(rest, Math.max(l.quantity - (l.taken ?? 0), 0));
    rest -= n;
    return n > 0 ? [{ id: l.id, n }] : [];
  });
}

// How many of the item's count systems already hold (their In Stock parts, and what was taken so far): the count keeps them
// (lib/inventory/usage.ts), so the shelf has that many less.
export const heldBySystems = (usage: Pick<ItemUsage, "parts"> | null | undefined) => (usage?.parts ?? []).reduce((n, p) => n + heldBy(p), 0);
// The same for an item on a page. A sheet item's parts take shares of a sheet, so nothing of it is held.
export const heldOf = (item: { sheet?: boolean; usage?: Pick<ItemUsage, "parts"> | null }) => (item.sheet ? 0 : heldBySystems(item.usage));
export const leftOnShelf = (item: { inStock: number; usage?: Pick<ItemUsage, "parts"> | null }) => Math.max(0, Math.floor(item.inStock) - heldBySystems(item.usage));
