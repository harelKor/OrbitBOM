// What an item still needs (Harel, 2026-10-27). Two separate needs: the season's (a number set on
// the item, whatever the robots use) and the robots' (their linked parts, from computeUsage). They
// are never added together; outside the Short views the bigger one counts.
// An "open order" is a COTS card for the item that's on its way: one sent from Inventory or added
// on the COTS page (no system) in Released, or any linked card on the Order List.

import { COTS_RELEASED, ORDER_STATUSES, COTS_IN_STOCK } from "@/config/cots";

export type NeedView = "season" | "robots" | "any";
export type Standing = "short" | "ordered" | "ok";
export type OpenOrder = { partId: string; status: string };

// `seasonNeedNew` (Harel, 2026-11-24): how many of the season need must be New, on an item with
// variants; `newStock` its New variants' count (lib/inventory/variants.ts newStockOf).
type Needs = {
  inStock: number;
  seasonNeed: number | null;
  // What batches cut this season (lib/fab/batchStock.ts). The need is for the whole season (Harel,
  // 2026-12-24), so a sheet already cut isn't missing from the shelf.
  seasonTaken?: number;
  sheet: boolean;
  usage: { need: number } | null;
  openOrder: OpenOrder | null;
  seasonNeedNew?: number | null;
  newStock?: number;
  variants?: unknown[];
};

const ORDERING = ORDER_STATUSES.filter((s) => s !== COTS_IN_STOCK) as string[];

export const hasSeasonNeed = (i: Pick<Needs, "seasonNeed">) => (i.seasonNeed ?? 0) > 0;
export const hasNewNeed = (i: Pick<Needs, "seasonNeedNew" | "variants">) => (i.variants?.length ?? 0) > 0 && (i.seasonNeedNew ?? 0) > 0;
// How many New ones the shelf misses of the New need (0 without one).
export function newMissing(i: Pick<Needs, "seasonNeedNew" | "variants" | "newStock">): number {
  if (!hasNewNeed(i)) return 0;
  const gap = i.seasonNeedNew! - (i.newStock ?? 0);
  return gap > 1e-9 ? Math.ceil(gap - 1e-9) : 0;
}
export const usedByRobots = (i: { usage: { parts: unknown[] } | null }) => (i.usage?.parts.length ?? 0) > 0;

// What of the season's need the shelf still has to hold.
export const seasonLeft = (i: Pick<Needs, "seasonNeed" | "seasonTaken">) => Math.max(0, (i.seasonNeed ?? 0) - (i.seasonTaken ?? 0));

// Y in the card's "X / Y": the view's need; null when nothing is needed.
export function neededFor(i: Needs, view: NeedView): number | null {
  const season = seasonLeft(i);
  const robots = i.usage?.need ?? 0;
  const y = view === "season" ? season : view === "robots" ? robots : Math.max(season, robots);
  return y > 0 ? y : null;
}

// How many more the shelf needs for that view. Sheets round up to whole sheets. The season's
// shortfall is the bigger of the whole stock's and the New stock's (Harel, 2026-11-24).
export function missing(i: Needs, view: NeedView): number {
  const y = neededFor(i, view);
  const gap = y == null ? 0 : y - i.inStock;
  const whole = gap > 1e-9 ? (i.sheet ? Math.ceil(gap - 1e-9) : Math.ceil(gap)) : 0;
  return view === "robots" ? whole : Math.max(whole, newMissing(i));
}

// The card's colour in the Short views: green as soon as the shelf has what's needed (even with
// an order still on its way), else orange on order, else red.
export function standing(i: Needs, view: NeedView): Standing {
  if (missing(i, view) === 0) return "ok";
  return i.openOrder ? "ordered" : "short";
}

// Whether a linked COTS card counts as an open order, and the newest of an item's cards.
export const isOpenOrder = (p: { status: string; systemId: string | null; restock: boolean }) =>
  ORDERING.includes(p.status) || (p.status === COTS_RELEASED && (p.systemId === null || p.restock));

export function newestOpenOrders<T extends { itemId: string; partId: string; status: string; systemId: string | null; restock: boolean; at: Date }>(rows: T[]) {
  const out = new Map<string, OpenOrder>();
  const sorted = rows.filter(isOpenOrder).sort((a, b) => +b.at - +a.at);
  for (const r of sorted) if (!out.has(r.itemId)) out.set(r.itemId, { partId: r.partId, status: r.status });
  return out;
}

// The COTS page that shows an open order's card.
export const orderHref = (o: OpenOrder) => `/cots/${o.status === COTS_RELEASED ? "released" : "order-list"}?part=${o.partId}`;
