// Inventory's work steps (plan/inventory-work.md): what Find, Low and Count list. Plain data work.
import type { Item, Location } from "@/components/inventory/types";
import { getCategory, specLine, type InvCategory } from "./categories";
import { inPlace, type Place } from "./places";
import { matchesSearch, searchRank } from "./searchWords";
import { hasSeasonNeed, missing, neededFor, standing } from "./season";

export const placeOf = (i: Pick<Item, "locationId" | "groupId">, groups: { id: string; locationId: string | null }[]) => i.locationId ?? groups.find((g) => g.id === i.groupId)?.locationId ?? null;

// Find: the items a search means, best name match first, then the ones on the shelf.
export function findItems(items: Item[], categories: InvCategory[], query: string): Item[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return items
    .filter((i) => matchesSearch([i.name, getCategory(categories, i.category)?.label, ...i.cotsLinks.map((l) => l.site), ...Object.values(i.specs)].join(" "), q))
    .sort((a, b) => searchRank(b.name, q) - searchRank(a.name, q) || +(b.inStock > 0) - +(a.inStock > 0) || a.name.localeCompare(b.name));
}

export const lineOf = (i: Item, categories: InvCategory[]) => {
  const c = getCategory(categories, i.category);
  return [c?.label, specLine(c, i.specs)].filter(Boolean).join(" · ");
};

// Low: what's missing and who needs it. `order` is how many to order now, less what the robots'
// own cards are already ordering; 0 means it's all on its way.
export type LowItem = { item: Item; need: number; missing: number; order: number; robots: boolean };
export function lowItems(items: Item[]): { toOrder: LowItem[]; onOrder: LowItem[] } {
  const rows = items
    .filter((i) => missing(i, "any") > 0)
    .map((i): LowItem => {
      const gap = missing(i, "any");
      return { item: i, need: neededFor(i, "any") ?? 0, missing: gap, order: standing(i, "any") === "ordered" ? 0 : Math.max(0, gap - (i.usage?.onOrder ?? 0)), robots: missing(i, "robots") > 0 };
    })
    // What a robot is waiting for comes before the season's spare stock.
    .sort((a, b) => +b.robots - +a.robots || a.item.name.localeCompare(b.item.name));
  return { toOrder: rows.filter((r) => r.order > 0), onOrder: rows.filter((r) => r.order === 0) };
}
export const forSeason = (i: Item) => hasSeasonNeed(i);

// Count: an item counted in the last month is done for this round.
export const COUNT_FRESH_DAYS = 30;
export function countedLately(i: Pick<Item, "countedAt">, now: number) {
  return !!i.countedAt && now - new Date(i.countedAt).getTime() < COUNT_FRESH_DAYS * 86_400_000;
}
export const itemsAt = (items: Item[], place: string, groups: { id: string; locationId: string | null }[], byId: Map<string, Place>) =>
  place === NOWHERE ? items.filter((i) => !placeOf(i, groups)) : items.filter((i) => inPlace(placeOf(i, groups), place, byId));
export const NOWHERE = "none";

// Each zone and drawer with items in it, and how many are still to count, the most first.
export function placesToCount(items: Item[], locations: Location[], groups: { id: string; locationId: string | null }[], now: number) {
  const left = new Map<string, { total: number; left: number }>();
  const add = (id: string, fresh: boolean) => {
    const n = left.get(id) ?? { total: 0, left: 0 };
    left.set(id, { total: n.total + 1, left: n.left + (fresh ? 0 : 1) });
  };
  const byId = new Map(locations.map((l) => [l.id, l]));
  for (const i of items) {
    const at = placeOf(i, groups);
    const fresh = countedLately(i, now);
    add(at ?? NOWHERE, fresh);
    const zone = at ? byId.get(at)?.parentId : null;
    if (zone) add(zone, fresh);
  }
  return left;
}
