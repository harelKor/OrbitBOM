"use server";

import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import { PRIORITIES } from "@/config/priorities";
import { db, schema } from "@/db";
import { batchCut, stockOf } from "@/lib/fab";
import { waitsForBatch } from "@/lib/fab/suggestBatches";
import { requireCapability } from "@/lib/mode";
import { pushBatchesGivenLater } from "@/lib/push/events";
import { myAccess } from "@/lib/projectAccess";
import { statusMachine } from "@/lib/status";
import { createFabBatch, moveToFabBatch } from "./actions";

const { batchStock, groupMembers, partGroups, parts, systems } = schema;

// One row of the window: the parts it showed ticked, and what it showed of them.
const rowShape = z.object({
  machine: z.string().max(40),
  stock: z.string().max(300),
  ids: z.array(z.uuid()).min(1).max(100),
  into: z.uuid().nullable(),
  madeBy: z.string().max(200).nullable(),
  priority: z.enum(PRIORITIES),
});
export type SuggestedRow = z.infer<typeof rowShape>;
// `left`: the parts that didn't go into a batch, and why in a few words.
export type SuggestedResult = { error?: string; made?: number; added?: number; left?: { id: string; why: string }[] };

// The parts as they are now: null = still waits for this batch, else why it stays out.
async function look(robotId: string, row: SuggestedRow): Promise<Map<string, string | null>> {
  const [now, taken] = await Promise.all([
    db
      .select({ part: parts })
      .from(parts)
      .innerJoin(systems, eq(systems.id, parts.systemId))
      .where(and(inArray(parts.id, row.ids), eq(systems.robotId, robotId), isNull(parts.removedFromCadAt))),
    db.select({ id: groupMembers.partId }).from(groupMembers).innerJoin(partGroups, eq(partGroups.id, groupMembers.groupId)).where(and(inArray(groupMembers.partId, row.ids), isNotNull(partGroups.machine))),
  ]);
  const byId = new Map(now.map(({ part }) => [part.id, part]));
  const inBatch = new Set(taken.map((t) => t.id));
  return new Map(
    row.ids.map((id) => {
      const p = byId.get(id);
      if (!p) return [id, "Not in the BOM any more"];
      if (inBatch.has(id)) return [id, "Already in a batch"];
      if (!waitsForBatch(p) || statusMachine(p) !== row.machine) return [id, "Has moved on"];
      return [id, stockOf(p) === row.stock ? null : "Its material changed"];
    }),
  );
}

// Whether the batch a row joins is still one nobody started.
async function unstarted(robotId: string, groupId: string): Promise<boolean> {
  const [[group], members, sheets] = await Promise.all([
    db.select({ machine: partGroups.machine }).from(partGroups).where(and(eq(partGroups.id, groupId), eq(partGroups.robotId, robotId))),
    db.select({ part: parts }).from(groupMembers).innerJoin(parts, eq(parts.id, groupMembers.partId)).where(and(eq(groupMembers.groupId, groupId), isNull(parts.removedFromCadAt))),
    db.select({ id: batchStock.id }).from(batchStock).where(and(eq(batchStock.groupId, groupId), isNull(batchStock.putBackAt))).limit(1),
  ]);
  return !!group?.machine && !sheets.length && batchCut(group.machine, members.map((m) => m.part)) === "waiting";
}

// "Make 5 batches" in Shop Fab's Suggest batches (Harel, 2026-12-29). Each row goes through Fab's own
// actions, which check, lock and save it by itself. A part someone changed since the window showed it
// is left out and named, and the rest of its row is still made.
export async function makeSuggestedBatches(robotId: string, rows: SuggestedRow[]): Promise<SuggestedResult> {
  const member = await requireCapability("work");
  const list = z.array(rowShape).min(1).max(60).safeParse(rows);
  if (!z.uuid().safeParse(robotId).success || !list.success) return { error: "Pick parts to batch." };
  const mine = await myAccess();
  if (mine && !mine.open.has(robotId)) return { error: "Unknown robot." };
  let made = 0;
  let added = 0;
  const left: { id: string; why: string }[] = [];
  const given: string[] = [];
  for (const row of list.data) {
    const open = !row.into || (await unstarted(robotId, row.into));
    if (!open) {
      left.push(...row.ids.map((id) => ({ id, why: "That batch was started or deleted" })));
      continue;
    }
    // Someone may take a part between the look and the save, which then refuses the whole row: look
    // again and make it without that part.
    for (let i = 0; ; i++) {
      const state = await look(robotId, row);
      const good = row.ids.filter((id) => state.get(id) === null);
      const r: { error?: string; batches?: string[] } | null = !good.length ? null : row.into ? await moveToFabBatch(row.into, good, null, null) : await createFabBatch(robotId, good, row.machine, undefined, undefined, { madeBy: row.madeBy, priority: row.priority, tell: false });
      if (r?.error && i < 2) continue;
      if (r && !r.error) {
        if (row.into) added++;
        else made++;
        if (row.madeBy) given.push(...(r.batches ?? []));
      }
      left.push(...row.ids.flatMap((id) => (state.get(id) ? [{ id, why: state.get(id)! }] : r?.error ? [{ id, why: r.error }] : [])));
      break;
    }
  }
  // Whoever got batches hears of all of them at once.
  pushBatchesGivenLater(given, member.id);
  return { made, added, left };
}
