import "server-only";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { fabStage } from "@/lib/fab";
import { shelfFact } from "@/lib/fab/batchStock";
import { autoStock, partSize } from "@/lib/fab/rawStock";
import type { SuggestFacts } from "@/lib/fab/suggestBatches";
import { releasedQuantity } from "@/lib/parts/released";
import { usageOf } from "./inventory";

const { groupMembers, members, partGroups, parts, systems } = schema;

export type SuggestMaker = { name: string; machines: string[] };
export type SuggestData = SuggestFacts & { makers: SuggestMaker[] };

// What Suggest batches needs and the page doesn't hold: the parts' sizes, what the shelf has of
// their materials, and who has which machine. Read when the window opens; nothing is laid out here
// (the browser does) and Onshape is never called.
export async function fabSuggestData(robotId: string): Promise<SuggestData> {
  const [rows, batched, makers] = await Promise.all([
    db
      .select({
        id: parts.id,
        material: parts.material,
        inventoryItemId: parts.inventoryItemId,
        geometry: parts.geometry,
        classification: parts.classification,
        quantity: parts.quantity,
        releasedQuantity,
        designState: parts.designState,
        process1: parts.process1,
        doneProcess1: parts.doneProcess1,
        addedProcesses: parts.addedProcesses,
        qaHeld: parts.qaHeld,
        cotsQa: parts.cotsQa,
      })
      .from(parts)
      .innerJoin(systems, eq(systems.id, parts.systemId))
      .where(and(eq(systems.robotId, robotId), isNull(parts.removedFromCadAt))),
    db.select({ partId: groupMembers.partId }).from(groupMembers).innerJoin(partGroups, eq(partGroups.id, groupMembers.groupId)).where(and(eq(partGroups.robotId, robotId), isNotNull(partGroups.machine))),
    db.select({ name: members.name, machines: members.machines }).from(members),
  ]);
  const inFab = rows.filter((r) => fabStage(r));
  const { items, cats } = await usageOf([...new Set(inFab.flatMap((r) => (r.inventoryItemId ? [r.inventoryItemId] : [])))]);
  const shelf = Object.fromEntries(items.map((i) => [i.id, shelfFact(i, cats)]));
  const taken = new Set(batched.map((b) => b.partId));
  const kindOf = (r: (typeof inFab)[number]) => (r.inventoryItemId && shelf[r.inventoryItemId]?.kind === "length" ? "length" : "plate");
  return {
    parts: Object.fromEntries(
      inFab.map((r) => {
        const auto = r.inventoryItemId ? null : autoStock(r);
        const size = partSize(r, kindOf(r));
        return [r.id, { size: "reason" in size ? null : { w: size.w, h: size.h }, ...(auto && { auto: { key: auto.key, title: auto.title } }), ...(taken.has(r.id) && { taken: true }) }];
      }),
    ),
    shelf,
    makers: makers.filter((m) => m.machines.length > 0),
  };
}
