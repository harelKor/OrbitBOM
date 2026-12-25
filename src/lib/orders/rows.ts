// The order pages' lines (one per bought thing, whichever systems ask for it) and the steps an
// order goes through on the Orders page (plan/orders-work.md). Plain data work, no React.
import type { CardPart } from "@/components/bom/types";
import { COTS_ARRIVED, COTS_IN_ROUTE, COTS_IN_STOCK, COTS_ORDERED, COTS_RELEASED } from "@/config/cots";
import { groupSameCots, orderAmount, siteOf } from "@/lib/cots";
import { orderStatus } from "@/lib/status";

// One line: a part, or the same part from several systems (`members`) shown with the total amount.
export type Row = { key: string; part: CardPart; members: CardPart[] };

export const NO_VENDOR = "No vendor";
export const vendorOf = (p: CardPart) => (p.cotsLinks?.[0] ? siteOf(p.cotsLinks[0]) : NO_VENDOR);

// The shelf of the first member with an item, covering every member on that item.
export function shelfOf(members: CardPart[]) {
  const first = members.find((m) => m.shelf)?.shelf;
  if (!first) return null;
  const same = members.filter((m) => m.shelf?.itemId === first.itemId);
  return { ...first, covered: same.reduce((n, m) => n + (m.shelf?.covered ?? 0), 0) };
}

// The lines, in the order their first part came. An inventory item sent to orders is its own line:
// it never joins a BOM part of the same name.
export function rowsOf(ps: CardPart[]): Row[] {
  const at = new Map(ps.map((p, i) => [p.id, i]));
  const lines = [...groupSameCots(ps.filter((p) => !p.restock)), ...ps.filter((p) => p.restock).map((p) => [p])].sort((a, b) => at.get(a[0].id)! - at.get(b[0].id)!);
  return lines.map((members) => {
    if (members.length === 1) return { key: members[0].id, part: members[0], members };
    const [first] = members;
    const sum = (f: "quantity" | "stockCount") => members.reduce((n, m) => n + m[f], 0);
    return {
      key: `cots:${first.id}`,
      members,
      part: {
        ...first,
        id: `cots:${first.id}`,
        quantity: sum("quantity"),
        stockCount: sum("stockCount"),
        shelf: shelfOf(members),
        shelfSuggestion: members.find((m) => m.shelfSuggestion)?.shelfSuggestion ?? null,
        memberIds: members.map((m) => m.id),
        // A merged line's name, given when it was merged (or since).
        orderName: members.find((m) => m.orderName)?.orderName ?? null,
        systemName: [...new Set(members.map((m) => m.systemName).filter(Boolean))].join(", "),
      },
    };
  });
}

// The amount to order: each part's (orderAmount), summed over the line.
export const rowAmount = (row: Row) => row.members.reduce((n, m) => n + orderAmount(m), 0);
export const rowCost = (row: Row) => (row.part.unitPrice == null ? null : row.part.unitPrice * rowAmount(row));

// ---------- Steps ----------

export const ORDER_STEPS = ["new", "buy", "way", "away"] as const;
export type OrderStep = (typeof ORDER_STEPS)[number];

// The step a part is at: New (released by CAD), To buy (Order List, Seen), On the way, Put away
// (arrived, not counted onto the shelf yet). Null: not being ordered.
export function stepOf(p: CardPart): OrderStep | null {
  const s = orderStatus(p);
  if (s === COTS_RELEASED) return "new";
  if (s === COTS_ORDERED || s === "Seen") return "buy";
  if (s === COTS_IN_ROUTE) return "way";
  if (s === COTS_ARRIVED) return "away";
  return null;
}

// The shelf already has all of a line that isn't bought yet (the card's "In Stock?" question).
export function onShelfAlready(row: Row): boolean {
  if (orderStatus(row.members[0]) === COTS_IN_STOCK) return false;
  return row.members.every((m) => {
    const s = m.shelf;
    if (!s || s.sheet || m.orderQty) return false;
    return s.restock ? s.met : s.covered >= Math.max(m.quantity, 1);
  });
}

// A line whose part has no inventory item can't be bought yet (lib/parts/cotsLink.ts): its count
// would have no shelf to land on.
export const needsItem = (row: Row) => row.members.some((m) => m.classification === "cots" && !m.inventoryItemId);

export type OrderGroup = { key: string; vendor: string | null; name: string; due: string | null; rows: Row[] };

// To buy: one group per vendor (biggest first, no vendor last), and one per named cart of parts
// with no product link.
// On the way and Put away: per vendor and delivery date, the soonest first, no date last.
export function groupsOf(parts: CardPart[], carts: { id: string; name: string | null; partIds: string[] }[], byDate: boolean): OrderGroup[] {
  const cartOf = new Map(carts.filter((c) => c.name).flatMap((c) => c.partIds.map((id) => [id, c] as const)));
  const groups = new Map<string, { group: Omit<OrderGroup, "rows">; parts: CardPart[] }>();
  for (const p of parts) {
    const cart = cartOf.get(p.id);
    const vendor = vendorOf(p);
    const due = byDate ? (p.cotsDeliveryDate ?? null) : null;
    const key = `${cart?.id ?? vendor}|${due ?? ""}`;
    const g = groups.get(key) ?? { group: { key, vendor: vendor === NO_VENDOR ? null : vendor, name: cart?.name ?? vendor, due }, parts: [] };
    g.parts.push(p);
    groups.set(key, g);
  }
  const out = [...groups.values()].map(({ group, parts }) => ({ ...group, rows: rowsOf(parts) }));
  return out.sort((a, b) =>
    byDate && a.due !== b.due ? (a.due ? (b.due ? a.due.localeCompare(b.due) : -1) : 1) : +!a.vendor - +!b.vendor || b.rows.length - a.rows.length || a.name.localeCompare(b.name),
  );
}
