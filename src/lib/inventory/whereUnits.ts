// Where an item's units are when the shelf has none (Harel, 2026-12-31): with systems (their In
// Stock parts and what Take took), lent to other teams, on their way, or borrowed from one. When
// there are none anywhere, the nearest sizes that are on the shelf. Pure: Scan's answers and the
// item window draw it (components/inventory/WhereUnits.tsx).

import { COTS_ARRIVED, COTS_IN_ROUTE } from "@/config/cots";
import { heldBy, type ItemUsage, type UsagePart } from "./usage";

export type WhereLine =
  | { kind: "system"; name: string; n: number } // "Robot · System"
  | { kind: "lent" | "route" | "arrived" | "order" | "borrowed"; n: number };

type Where = {
  inStock: number;
  sheet?: boolean;
  usage?: Pick<ItemUsage, "parts" | "onOrder" | "orderOf"> | null;
  lent?: { count: number } | null;
  borrowed?: { count: number } | null;
};

const held = (parts: UsagePart[]) => parts.reduce((n, p) => n + heldBy(p), 0);

// What's left on the shelf to take: the count less what systems hold. A sheet item's parts take
// shares of a sheet, so nothing of it is held.
export const onShelf = (item: Where) => Math.max(0, Math.floor(item.inStock) - (item.sheet ? 0 : held(item.usage?.parts ?? [])));

export function whereUnits(item: Where): WhereLine[] {
  const parts = item.usage?.parts ?? [];
  const lines: WhereLine[] = [];
  if (!item.sheet) {
    const bySystem = new Map<string, number>();
    for (const p of parts) {
      const n = heldBy(p);
      if (n <= 0) continue;
      const name = `${p.robotName} · ${p.systemName}`;
      bySystem.set(name, (bySystem.get(name) ?? 0) + n);
    }
    for (const [name, n] of [...bySystem].sort((a, b) => b[1] - a[1])) lines.push({ kind: "system", name, n });
  }
  if (item.lent?.count) lines.push({ kind: "lent", n: item.lent.count });
  // On order, split by how far it got: each card's own share of `onOrder`, so a refill card or a
  // set amount counts as the order pages count it.
  const share = (s: string) => parts.filter((p) => p.status === s).reduce((n, p) => n + (item.usage?.orderOf.get(p.partId) ?? 0), 0);
  const route = share(COTS_IN_ROUTE);
  const arrived = share(COTS_ARRIVED);
  const order = Math.max(0, (item.usage?.onOrder ?? 0) - route - arrived);
  if (arrived) lines.push({ kind: "arrived", n: arrived });
  if (route) lines.push({ kind: "route", n: route });
  if (order) lines.push({ kind: "order", n: order });
  if (item.borrowed?.count) lines.push({ kind: "borrowed", n: item.borrowed.count });
  return lines;
}

type Sized = { id: string; name: string; category: string; specs: Record<string, string>; inStock: number };

const norm = (v: string) => v.trim().toLowerCase();
const numberIn = (v: string) => {
  const m = v.replace(",", ".").match(/-?\d+(\.\d+)?(\s*\/\s*\d+)?/);
  if (!m) return null;
  const [a, b] = m[0].split("/").map((s) => Number(s.trim()));
  return b ? a / b : a;
};
const numbersIn = (v: string) => [...v.matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(",", ".")));

// How far apart two values are: 0 the same, up to 1 for wholly different. Sizes count by how far
// their numbers are (12 mm is nearer 10 mm than 30 mm).
function apart(a: string | undefined, b: string | undefined) {
  if (a == null || b == null) return 1;
  if (norm(a) === norm(b)) return 0;
  const x = numberIn(a);
  const y = numberIn(b);
  if (x == null || y == null) return 1;
  return Math.min(1, Math.abs(x - y) / Math.max(Math.abs(x), Math.abs(y), 1e-9));
}

// Items of the same category on the shelf, nearest first: by their fields, or by the numbers in
// their names when the item has no fields. Only ones that share something with it.
export function nearestSizes<T extends Sized>(item: Omit<Sized, "inStock">, items: T[], most = 3): T[] {
  const keys = Object.keys(item.specs).filter((k) => item.specs[k]?.trim());
  const nums = numbersIn(item.name);
  const far = (o: Omit<Sized, "inStock">) => {
    if (keys.length) return keys.reduce((d, k) => d + apart(item.specs[k], o.specs[k]), 0) / keys.length;
    if (!nums.length) return 1;
    const theirs = numbersIn(o.name);
    if (theirs.length !== nums.length) return 1;
    return nums.reduce((d, n, i) => d + apart(String(n), String(theirs[i])), 0) / nums.length;
  };
  return items
    .filter((o) => o.id !== item.id && o.category === item.category && o.inStock > 0)
    .map((o) => ({ o, d: far(o) }))
    .filter((x) => x.d < 1)
    .sort((a, b) => a.d - b.d || a.o.name.localeCompare(b.o.name))
    .slice(0, most)
    .map((x) => x.o);
}
