import "server-only";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { cachedQuery } from "@/lib/data/cache";
import { allIssues } from "@/lib/data/issues";
import { usageOf } from "@/lib/data/inventory";
import { leftOnShelf } from "@/lib/inventory/takePlan";
import { unusedSpares } from "@/lib/parts/spareCount";
import { groupByPart } from "./rules";

const { parts, robots } = schema;

// Every part that broke in a season (robots.year), the most broken first, for the pit page's lists
// (plan/robot-issues.md). `partIds`: its rows on each robot; `sparesLeft`: their spares, made or on
// their way, not used yet; for a bought part, the shelf's too (a bearing with 40 on it has spares).
export type BrokenPart = { partKey: string | null; partCode: string | null; partName: string | null; partIds: string[]; systemId: string | null; robotIds: string[]; times: number; lastAt: string; sparesLeft: number };

// Those with no spare left, for the Pit page: what to make or buy before the next event.
export const noSpareLeft = async (year: number) => (await brokenParts(year)).filter((p) => p.sparesLeft === 0);

export async function brokenParts(year: number): Promise<BrokenPart[]> {
  const [rows, season] = await Promise.all([allIssues(), cachedQuery(db.select({ id: robots.id, year: robots.year }).from(robots), ["robots"])]);
  const robotIds = new Set(season.filter((r) => r.year === year).map((r) => r.id));
  const groups = groupByPart(rows.filter((r) => r.about === "part" && r.kind === "broke" && robotIds.has(r.robotId)));
  const uniq = <T,>(list: (T | null)[]) => [...new Set(list.filter((v): v is T => v !== null))];
  const ids = uniq(groups.flat().map((r) => r.partId));
  const copies = ids.length ? await db.select({ spareOf: parts.spareOf, quantity: parts.quantity, inRobot: parts.inRobot }).from(parts).where(inArray(parts.spareOf, ids)) : [];
  const bought = ids.length ? await db.select({ id: parts.id, itemId: parts.inventoryItemId }).from(parts).where(and(inArray(parts.id, ids), eq(parts.classification, "cots"), isNotNull(parts.inventoryItemId))) : [];
  const itemOf = new Map(bought.map((b) => [b.id, b.itemId!]));
  const { items, usage } = await usageOf(uniq([...itemOf.values()]));
  const onShelf = new Map(items.map((i) => [i.id, i.station ? 0 : Math.max(leftOnShelf({ inStock: i.inStock, usage: usage.get(i.id) }), 0)]));
  return groups
    .map((g) => {
      const partIds = uniq(g.map((r) => r.partId));
      return {
        partKey: g[0].partKey,
        partCode: g[0].partCode,
        partName: g[0].partName,
        partIds,
        systemId: g[0].systemId,
        robotIds: uniq(g.map((r) => r.robotId)),
        times: g.length,
        lastAt: g.reduce((a, r) => (r.happenedAt > a ? r.happenedAt : a), g[0].happenedAt).toISOString(),
        sparesLeft: unusedSpares(copies.filter((c) => c.spareOf && partIds.includes(c.spareOf))) + uniq(partIds.map((id) => itemOf.get(id) ?? null)).reduce((n, id) => n + (onShelf.get(id) ?? 0), 0),
      };
    })
    .sort((a, b) => b.times - a.times || b.lastAt.localeCompare(a.lastAt));
}
