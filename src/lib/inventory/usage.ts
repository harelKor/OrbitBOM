// Inventory allocation: all active robots share one shelf (Harel, 2026-10-22), so an item's need
// is the sum of every linked part's quantity. Stock fills the parts in a fixed order: parts already
// In Stock first (they got their units), then parts being ordered, then the rest, each group in
// the order the parts came in. Computed on read, never stored, so counts can't drift.
// Sheet items (plates) list the parts that use them, but a part's share of a sheet isn't known, so
// they have no need and nothing is ever short.

import { COTS_IN_STOCK, COTS_ORDERED, COTS_RELEASED, ORDER_STATUSES } from "@/config/cots";

export type UsagePart = {
  partId: string;
  inventoryItemId: string;
  quantity: number;
  robotId: string;
  robotName: string;
  systemId?: string;
  systemName: string;
  partName: string;
  status?: string;
  inStock?: boolean; // done, bought or made: it holds its share already ("Currently in")
  orderQty?: number | null; // the amount typed (or frozen at In Route) on the order pages
  taken?: number; // units it took off the shelf ("4/8 taken" while it waits for the rest)
  away?: number; // units known not to be in the item's drawer: `awayOf`
};

// How many of a bought part's units are known to have left the drawer: taken with Take, counted into the
// robot, or all of them once it was sent to assembly (Harel, 2026-12-31).
export const awayOf = (p: { quantity: number; taken?: number | null; inRobot?: number | null; sent?: boolean }) =>
  Math.min(Math.max(p.taken ?? 0, p.inRobot ?? 0, p.sent ? p.quantity : 0, 0), Math.max(p.quantity, 0));

// Units a part has with it, though the item's count keeps them: all of an In Stock one's, or those
// taken so far (Harel, 2026-12-29).
export const heldBy = (p: Pick<UsagePart, "status" | "quantity" | "taken">) => (p.status === COTS_IN_STOCK ? p.quantity : Math.min(Math.max(p.taken ?? 0, 0), p.quantity));

export type RobotAllocation = { robotId: string; robotName: string; needed: number; allocated: number };

export type ItemUsage = {
  parts: UsagePart[];
  robots: RobotAllocation[];
  need: number; // units every active robot's parts need together (0 for a sheet item)
  covered: number; // how many of those the stock covers
  short: number; // need − covered
  free: number; // stock no part needs
  coveredOf: Map<string, number>; // per part
  // Every unit of the item on order and not arrived: the robots' own COTS cards (Released through
  // Arrived; a set amount, else what each still orders) and, after `withRefills`, the refill cards
  // ordered at a set amount. A card Inventory sends to refill the shelf orders only the rest (audit
  // 2026-11-25, ORD-2), and the order pages show it so nobody buys the same units twice.
  onOrder: number;
  orderOf: Map<string, number>; // each card's own share of `onOrder`
  // Per part: units of a refill order already on its way that count for it, so it orders that many
  // fewer (empty until `withRefills`).
  coming: Map<string, number>;
};

// A robot's card that is being ordered and hasn't reached the shelf yet.
const ORDERING_CARD = new Set<string>([COTS_RELEASED, ...ORDER_STATUSES.filter((s) => s !== COTS_IN_STOCK)]);
export const isOrderingCard = (status: string | undefined) => !!status && ORDERING_CARD.has(status);
const hasSetAmount = (p: Pick<UsagePart, "status" | "orderQty">) => isOrderingCard(p.status) && p.orderQty != null;

// What a part asks of the shelf: a card being ordered at a set amount (typed, or kept at In Route)
// gets the rest of its need there. Without this, two cards sharing an item each counted on the same
// units, or neither did, and too few or too many were ordered (2026-12-24).
// Never less than what it already took.
const asks = (p: UsagePart) => (hasSetAmount(p) ? Math.max(0, p.quantity - p.orderQty!, heldBy(p)) : p.quantity);

// The order the shelf is shared out in: In Stock, then cards whose amount is set (they ordered only
// what the shelf didn't have for them, so they get it first whenever another card was clicked),
// then the rest of the Order List, then everything else. With the set cards level with the others,
// a card reaching the Order List later took the units a frozen card counted on, and too few were
// bought (2026-12-30).
const rank = (p: UsagePart) => (p.status === COTS_IN_STOCK ? 0 : hasSetAmount(p) ? 1 : p.status && (ORDER_STATUSES as string[]).includes(p.status) ? 2 : 3);
const inShareOrder = (parts: UsagePart[]) =>
  parts
    .map((p, i) => ({ p, i }))
    .sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i)
    .map(({ p }) => p);

export function computeUsage(stock: Map<string, number>, parts: UsagePart[], sheetItems: Set<string> = new Set()): Map<string, ItemUsage> {
  const byItem = new Map<string, UsagePart[]>();
  for (const part of parts) {
    const list = byItem.get(part.inventoryItemId);
    if (list) list.push(part);
    else byItem.set(part.inventoryItemId, [part]);
  }
  const result = new Map<string, ItemUsage>();
  for (const [itemId, itemParts] of byItem) {
    const inStock = stock.get(itemId) ?? 0;
    const sheet = sheetItems.has(itemId);
    const ordered = inShareOrder(itemParts);
    // First everyone's own units, then the shelf in order: nobody else is promised the 4 a card took.
    const claims = [...ordered.map((p) => ({ partId: p.partId, quantity: heldBy(p) })), ...ordered.map((p) => ({ partId: p.partId, quantity: asks(p) - heldBy(p) }))];
    const coveredOf = sheet ? new Map<string, number>() : allocateToParts(inStock, claims);
    // What's left after everyone's ask goes to the cards ordering a set amount, up to their need: their
    // count shows what is on the shelf for them, and nobody's amount changes (theirs is set).
    let left = Math.floor(inStock) - [...coveredOf.values()].reduce((n, c) => n + c, 0);
    for (const p of sheet ? [] : ordered) {
      const more = Math.min(Math.max(left, 0), p.quantity - asks(p));
      if (more > 0) coveredOf.set(p.partId, (coveredOf.get(p.partId) ?? 0) + more);
      left -= Math.max(more, 0);
    }
    const robots: RobotAllocation[] = [];
    for (const part of itemParts) {
      let robot = robots.find((r) => r.robotId === part.robotId);
      if (!robot) robots.push((robot = { robotId: part.robotId, robotName: part.robotName, needed: 0, allocated: 0 }));
      if (sheet) continue;
      robot.needed += part.quantity;
      robot.allocated += coveredOf.get(part.partId) ?? 0;
    }
    const need = sheet ? 0 : itemParts.reduce((n, p) => n + p.quantity, 0);
    const covered = Math.min(need, inStock);
    const orderOf = new Map<string, number>();
    for (const p of sheet ? [] : itemParts) if (isOrderingCard(p.status)) orderOf.set(p.partId, p.orderQty ?? Math.max(0, p.quantity - (coveredOf.get(p.partId) ?? 0)));
    const onOrder = [...orderOf.values()].reduce((n, q) => n + q, 0);
    result.set(itemId, { parts: itemParts, robots, need, covered, short: need - covered, free: Math.max(0, inStock - need), coveredOf, onOrder, orderOf, coming: new Map() });
  }
  return result;
}

// What the shelf covers of an item's parts if some In Stock ones only had `had` units of their own and
// waited for the rest. In Stock parts hold their whole amount, so without this one that CAD wants more
// of took its extra units from another part that has them (2026-12-31).
export function coveredWhileWaiting(parts: UsagePart[], inStock: number, had: Map<string, number>): Map<string, number> {
  const [itemId] = parts.map((p) => p.inventoryItemId);
  if (!itemId) return new Map();
  const waiting = parts.map((p) => (had.has(p.partId) ? { ...p, status: COTS_ORDERED, orderQty: null, taken: had.get(p.partId)! } : p));
  return computeUsage(new Map([[itemId, inStock]]), waiting).get(itemId)!.coveredOf;
}

// Units ordered at a set amount (typed, or kept at In Route) that no part in the BOM's need holds, and
// not arrived: a card Inventory sent to refill the shelf, or a part CAD removed while its order was on
// its way (lib/parts/onOrder.ts). `units` come whatever the robots' own cards do.
export type Refill = { partId: string; units: number };

// Adds an item's refill orders to its usage (audit DATA-9 / DATA-15). `short`: what the item misses
// with nothing on order (restockShort with no orders). Every order together buys `units + onOrder`;
// what that is beyond `short` the item doesn't need, so up to that many of the refill's units go to
// the robots' cards still to be bought (no set amount), in the order the shelf is shared out, and
// those cards order that many fewer. A refill sized while a robot card was already ordering its own
// leaves nothing over, so that card still orders: no unit is counted on both sides.
export function withRefills(u: ItemUsage, refills: Refill[], short: number): ItemUsage {
  const units = refills.reduce((n, r) => n + Math.max(0, r.units), 0);
  if (!units) return u;
  const orderOf = new Map(u.orderOf);
  const coming = new Map<string, number>();
  let spare = Math.min(units, Math.max(0, units + u.onOrder - short));
  for (const p of inShareOrder(u.parts)) {
    if (spare <= 0) break;
    if (!isOrderingCard(p.status) || p.orderQty != null) continue;
    const take = Math.min(orderOf.get(p.partId) ?? 0, spare);
    if (take <= 0) continue;
    coming.set(p.partId, take);
    orderOf.set(p.partId, (orderOf.get(p.partId) ?? 0) - take);
    spare -= take;
  }
  for (const r of refills) orderOf.set(r.partId, (orderOf.get(r.partId) ?? 0) + Math.max(0, r.units));
  const given = [...coming.values()].reduce((n, c) => n + c, 0);
  return { ...u, onOrder: u.onOrder - given + units, orderOf, coming };
}

// The usage of an item no robot part uses, for the orders that are still coming for it.
export const emptyUsage = (inStock: number): ItemUsage => ({ parts: [], robots: [], need: 0, covered: 0, short: 0, free: Math.max(0, inStock), coveredOf: new Map(), onOrder: 0, orderOf: new Map(), coming: new Map() });

// How many of a part's units the stock covers, filling the parts in order.
export function allocateToParts(inStock: number, parts: { partId: string; quantity: number }[]) {
  let left = Math.floor(inStock);
  const out = new Map<string, number>();
  for (const p of parts) {
    const take = Math.min(p.quantity, Math.max(left, 0));
    left -= take;
    out.set(p.partId, (out.get(p.partId) ?? 0) + take);
  }
  return out;
}
