"use server";

import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { areaOfMachine, batchPrinters, getMachine } from "@/config/machines";
import { PRIORITIES, type Priority } from "@/config/priorities";
import { IN_PROCESS_LATER, RELEASED_LATER, STATUSES, processStatusOf, type StatusName } from "@/config/statuses";
import { db, schema } from "@/db";
import { requireCapability, statusChangeDenied } from "@/lib/mode";
import { IN_PROCESS_STATUS, JOIN_STATUSES, READY_STATUS, READY_STATUSES, batchWaiting, fabBatchName, fabBatchRefusal, fabStage, isWaiting, stockOf } from "@/lib/fab";
import { deleteBatch, keepForBatch, notOursForBatch, sameForBatch, shareForBatch, takeForBatch, undoForBatch } from "@/lib/fab/batchStock";
import { packAsk, sendPack, takeDelivery } from "@/lib/factory/packStore";
import { gatherMine } from "@/lib/fab/gatherMine";
import { reportError } from "@/lib/health/appErrors";
import { SIZE_KEY, type PieceRow } from "@/lib/inventory/stock";
import { applyPartChanges } from "@/lib/parts/apply";
import { pushBatchesGivenLater } from "@/lib/push/events";
import { computeStatus, isMidQa, statusMachine } from "@/lib/status";
import { deleteObjects, fileKeysForGroup } from "@/lib/storage/cleanup";
import { isUuid } from "@/lib/uuid";

const { partGroups, groupMembers, parts, robots, systems } = schema;

export type ActionResult = { error?: string; message?: string };

function refresh() {
  revalidatePath("/robots", "layout");
}

// The robot's parts among `partIds`, with the identity kept for Why? and Recover.
async function robotParts(robotId: string, partIds: string[]) {
  if (!partIds.length || partIds.some((id) => !isUuid(id))) return [];
  return db
    .select({
      id: parts.id,
      sourceDid: parts.sourceDid,
      sourceEid: parts.sourceEid,
      onshapePartId: parts.onshapePartId,
      onshapeName: parts.onshapeName,
      displayName: parts.displayName,
    })
    .from(parts)
    .innerJoin(systems, eq(systems.id, parts.systemId))
    .where(and(inArray(parts.id, partIds), eq(systems.robotId, robotId)));
}

const snapshot = (p: Awaited<ReturnType<typeof robotParts>>[number]) => ({
  did: p.sourceDid,
  eid: p.sourceEid,
  partId: p.onshapePartId,
  name: p.onshapeName ?? p.displayName,
});

const COLOR = /^#[0-9a-f]{6}$/i;

export async function removeFromGroup(groupId: string, partId: string): Promise<ActionResult> {
  await requireCapability("work");
  if (!isUuid(groupId) || !isUuid(partId)) return { error: "Unknown part." };
  await db.delete(groupMembers).where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.partId, partId)));
  refresh();
  return {};
}

// A factory pack's zip was downloaded (lib/factory/packStore.ts, Harel 2026-12-31): what to ask about it.
export async function packDownloaded(groupId: string): Promise<{ error?: string; ask?: { at: string; parts: number } | null }> {
  await requireCapability("work");
  if (!isUuid(groupId)) return { error: "Unknown pack." };
  refresh();
  return { ask: await packAsk(groupId) };
}

export async function markPackSent(groupId: string, zipAt: string): Promise<ActionResult> {
  const member = await requireCapability("work");
  if (!isUuid(groupId)) return { error: "Unknown pack." };
  const r = await sendPack(groupId, String(zipAt), member.id);
  refresh();
  return r;
}

const delivery = z.array(z.tuple([z.string().uuid(), z.number().int().min(1).max(100_000)])).min(1).max(1000);
export async function packCame(groupId: string, stamp: string, came: [string, number][]): Promise<ActionResult> {
  const member = await requireCapability("work");
  const parsed = delivery.safeParse(came);
  if (!isUuid(groupId) || !parsed.success) return { error: "Unknown pack." };
  const r = await takeDelivery(groupId, String(stamp), new Map(parsed.data), member.id);
  refresh();
  return r;
}

const groupDetails = z.object({
  name: z.string().trim().min(1, "Group name is required.").optional(),
  color: z.string().regex(COLOR).nullable().optional(),
  description: z
    .string()
    .trim()
    .max(2000)
    .transform((v) => v || null)
    .nullable()
    .optional(),
  priority: z.enum(PRIORITIES).optional(),
  madeBy: z.string().trim().min(1).max(200).nullable().optional(),
  printer: z.string().max(40).nullable().optional(), // one of its machine's (batchPrinters)
});
const noSuchPrinter = (machine: string | null | undefined, printer: string | null | undefined) => !!printer && !batchPrinters(machine).some((p) => p.id === printer);

export async function updateGroup(groupId: string, details: unknown): Promise<ActionResult> {
  const member = await requireCapability("work");
  if (!isUuid(groupId)) return { error: "Unknown group." };
  const parsed = groupDetails.safeParse(details);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const to = parsed.data.madeBy;
  const [before] = to || parsed.data.printer ? await db.select({ madeBy: partGroups.madeBy, machine: partGroups.machine }).from(partGroups).where(eq(partGroups.id, groupId)) : [];
  if (noSuchPrinter(before?.machine, parsed.data.printer)) return { error: "Unknown printer." };
  await db.update(partGroups).set(parsed.data).where(eq(partGroups.id, groupId));
  if (to && before && before.madeBy !== to) pushBatchesGivenLater([groupId], member.id);
  refresh();
  return {};
}

const layoutState = z.object({
  gap: z.number().min(0).max(200),
  margin: z.number().min(0).max(200),
  sheetKey: z.string().max(40),
  sig: z.string().max(40).optional(), // layoutSig
  sheet: z.tuple([z.number().min(0).max(100_000), z.number().min(0).max(100_000)]).optional(),
  clashes: z.array(z.string().max(60)).max(5000).optional(),
  placements: z
    .array(z.object({ partId: z.uuid(), copy: z.number().int().min(0).max(10_000), x: z.number().finite(), y: z.number().finite(), rotation: z.number().finite() }))
    .max(5000),
});

// The Auto Layout window's state, kept so reopening it shows the same layout. Merged into
// layout_data, so the batch's Onshape assembly (its `onshape` key) stays.
export async function saveBatchLayout(groupId: string, state: unknown): Promise<ActionResult> {
  await requireCapability("work");
  if (!isUuid(groupId)) return { error: "Unknown batch." };
  const parsed = layoutState.safeParse(state);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await db
    .update(partGroups)
    .set({ layoutData: sql`coalesce(${partGroups.layoutData}, '{}'::jsonb) || ${JSON.stringify(parsed.data)}::jsonb` })
    .where(eq(partGroups.id, groupId));
  return {};
}

// The layout window's face choice (Flip, or a face clicked in its 3D preview): the part's copies
// lie on that face in the layout, in Onshape Layout and in the batch's DXFs. `down` is the
// face's outward normal in Part Studio axes; null goes back to the automatic choice.
export async function setPartFace(groupId: string, partId: string, down: [number, number, number] | null): Promise<ActionResult> {
  await requireCapability("work");
  if (!isUuid(groupId) || !isUuid(partId)) return { error: "Unknown part." };
  const parsed = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]).nullable().safeParse(down);
  if (!parsed.success) return { error: "Unknown face." };
  const n = parsed.data && Math.hypot(...parsed.data);
  if (parsed.data && !(n! > 0.5 && n! < 1.5)) return { error: "Unknown face." };
  const face = parsed.data && (parsed.data.map((x) => Math.round((x / n!) * 1e6) / 1e6) as [number, number, number]);
  const [member] = await db.select({ id: groupMembers.partId }).from(groupMembers).where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.partId, partId)));
  if (!member) return { error: "That part isn't in this batch." };
  const faces = sql`coalesce(${partGroups.layoutData} -> 'faces', '{}'::jsonb)`;
  await db
    .update(partGroups)
    .set({
      layoutData: face
        ? sql`coalesce(${partGroups.layoutData}, '{}'::jsonb) || jsonb_build_object('faces', ${faces} || jsonb_build_object(${partId}::text, ${JSON.stringify(face)}::jsonb))`
        : sql`coalesce(${partGroups.layoutData}, '{}'::jsonb) || jsonb_build_object('faces', ${faces} - ${partId}::text)`,
    })
    .where(eq(partGroups.id, groupId));
  return {};
}

// `putBack`: the sheet a fab batch took goes back on the shelf too, when nobody started cutting it.
export async function deleteGroup(groupId: string, putBack = false): Promise<ActionResult> {
  const member = await requireCapability("work");
  if (!isUuid(groupId)) return {};
  const keys = await fileKeysForGroup(groupId);
  const r = await deleteBatch(groupId, putBack, member);
  if (r.error) return r;
  await deleteObjects(keys);
  if (putBack) return stockDone(r);
  refresh();
  return {};
}

// A batch's sheet (src/lib/fab/batchStock.ts, Harel 2026-12-24): the same people who step an item's
// stock in Inventory. `stamp`: what the member's page showed, so two phones take one sheet.
const stockDone = (r: ActionResult): ActionResult => {
  refresh(); // on a refusal too: the page then shows who answered
  if (!r.error) revalidatePath("/inventory");
  return r;
};
const sizes = z.array(z.string().regex(SIZE_KEY)).max(50);
const pieces = z.array(z.object({ size: z.string().regex(SIZE_KEY), count: z.number().int().min(1).max(50) })).min(1).max(50);

export async function takeBatchStock(groupId: string, stamp: string, take: PieceRow[], kept: string[] = []): Promise<ActionResult> {
  const member = await requireCapability("work");
  const [t, k] = [pieces.safeParse(take), sizes.safeParse(kept)];
  if (!isUuid(groupId) || !t.success || !k.success) return { error: "Unknown piece size." };
  return stockDone(await takeForBatch(groupId, String(stamp), t.data, k.data, member));
}

export async function shareBatchStock(groupId: string, stamp: string, sheet: string): Promise<ActionResult> {
  const member = await requireCapability("work");
  if (!isUuid(groupId) || !isUuid(sheet)) return { error: "Unknown batch." };
  return stockDone(await shareForBatch(groupId, String(stamp), sheet, member));
}

export async function sameBatchStock(groupId: string, stamp: string): Promise<ActionResult> {
  await requireCapability("work");
  if (!isUuid(groupId)) return { error: "Unknown batch." };
  return stockDone(await sameForBatch(groupId, String(stamp)));
}

export async function notOurBatchStock(groupId: string, stamp: string): Promise<ActionResult> {
  const member = await requireCapability("work");
  if (!isUuid(groupId)) return { error: "Unknown batch." };
  return stockDone(await notOursForBatch(groupId, String(stamp), member));
}

export async function keepBatchOffcut(groupId: string, stamp: string, kept: string[]): Promise<ActionResult> {
  const member = await requireCapability("work");
  const k = sizes.safeParse(kept);
  if (!isUuid(groupId) || !k.success) return { error: "Unknown piece size." };
  return stockDone(await keepForBatch(groupId, String(stamp), k.data, member));
}

export async function undoBatchStock(groupId: string, stamp: string, line: string): Promise<ActionResult> {
  const member = await requireCapability("work");
  if (!isUuid(groupId) || !isUuid(line)) return { error: "Unknown batch." };
  return stockDone(await undoForBatch(groupId, String(stamp), line, member));
}

// Released P2+ / In Process 2+ are each part's own numbered status, not one for a whole group.
const statusNames = STATUSES.map((s) => s.name).filter((s) => !processStatusOf(s)) as string[];
// A batch's status as To Fab shows it may be grouped (a CNC batch is "Released P2+"): each part
// takes it at the process it is at (`atProcess`, statusAtProcess), so Released and In Process 1
// stand for them here (audit 2026-11-25, FAB-2).
const plainStatus = (s: string): StatusName | null =>
  s === RELEASED_LATER ? READY_STATUS : s === IN_PROCESS_LATER ? "In Process 1" : statusNames.includes(s) ? (s as StatusName) : null;
// Why a Shop Fab part can't be batched as it is now (audit 2026-11-25, FAB-3): a batch starts from
// parts waiting under Released, or for their next machine (Released P2+); parts already in process may
// move between batches; finished parts and parts not released yet stay out.
function notBatchable(list: (typeof parts.$inferSelect)[], inProcessToo: boolean): string | null {
  const off = list.find((p) => {
    const stage = fabStage(p);
    return stage !== "ready" && !(inProcessToo && stage === "inProcess") && computeStatus(p) !== RELEASED_LATER;
  });
  if (!off) return null;
  const name = off.displayName ?? off.onshapeName ?? "A part";
  return inProcessToo ? `${name} is finished or not released yet: it can't join a batch.` : `${name} isn't waiting under Released: only Released parts start a batch.`;
}

const MOVED_ON = "These parts have moved on. Refresh and look again.";

// Shop Fab's ＋ Batch: the selected parts become a batch on one machine, named after the machine
// and the day ("Laser 21/10"). Every part must be at that machine now and have a material; parts of
// several stocks make one batch each.
// The batch waits in Batched (its parts in Released, or Reproduction) unless `status` puts it
// elsewhere. It has no maker unless `hand` says who it's for: whoever starts it takes it (Harel,
// 2026-12-25), and is told (`tell` false: the caller tells them of several rows at once).
export async function createFabBatch(
  robotId: string,
  partIds: string[],
  machineId: string,
  picked?: string,
  customName?: string,
  hand?: { madeBy?: string | null; priority?: Priority; printer?: string | null; tell?: boolean },
): Promise<ActionResult & { batches?: string[] }> {
  const status = picked ? plainStatus(picked) : undefined;
  if (status === null) return { error: "Unknown status." };
  const member = await requireCapability("work");
  if (!isUuid(robotId)) return { error: "Unknown robot." };
  const given = groupDetails.pick({ madeBy: true, priority: true, printer: true }).safeParse(hand ?? {});
  if (!given.success) return { error: given.error.issues[0].message };
  const machine = getMachine(machineId);
  if (!machine) return { error: "Pick the machine for this batch." };
  if (noSuchPrinter(machine.id, given.data.printer)) return { error: "Unknown printer." };
  if (!partIds.length || partIds.some((id) => !isUuid(id))) return { error: "Pick parts to batch." };
  const area = !!areaOfMachine(machine.id);
  const check = (rows: (typeof parts.$inferSelect)[]) => {
    // Parts of several stocks make one batch per stock (Harel, 2026-11-20: a batch is one stock).
    const byStock = new Map<string, typeof rows>();
    for (const part of rows) {
      const k = area ? "" : (stockOf(part) ?? "");
      byStock.set(k, [...(byStock.get(k) ?? []), part]);
    }
    for (const list of byStock.values()) {
      const error = fabBatchRefusal(machine, list) ?? (area ? null : notBatchable(list, !!status));
      if (error) return { error };
    }
    // A Shop Fab part waiting under Released stays as it is: a part approved at QA for its next
    // process is Released P2+ there and keeps its earlier processes (audit 2026-11-25, FAB-1).
    const move = status ? rows : rows.filter((part) => (area ? !(READY_STATUSES as string[]).includes(computeStatus(part)) : fabStage(part) !== "ready" && computeStatus(part) !== RELEASED_LATER));
    return { byStock, move: move.map((p) => p.id) };
  };
  const rows = (
    await db
      .select({ part: parts })
      .from(parts)
      .innerJoin(systems, eq(systems.id, parts.systemId))
      .where(and(inArray(parts.id, partIds), eq(systems.robotId, robotId)))
  ).map((r) => r.part);
  if (!rows.length) return { error: "Pick parts to batch." };
  const seen = check(rows);
  if (seen.error !== undefined) return { error: seen.error };
  const denied = seen.move.length ? await statusChangeDenied(seen.move, { status: status ?? READY_STATUS }) : null;
  if (denied) return { error: denied };

  // The name typed in the Fab bar, else "<machine> D/M".
  const base = customName?.trim().slice(0, 80) || fabBatchName(machine.name);

  // One transaction: the batch, its parts and their status save together. The robot is locked so
  // two members pressing Fab at once get "Laser 03/11" and "Laser 03/11 (2)", and a part already
  // in another fab batch (someone just batched it) is refused rather than put in two.
  const result = await db.transaction(async (tx) => {
    await tx.select({ id: robots.id }).from(robots).where(eq(robots.id, robotId)).for("update");
    const taken = await tx
      .select({ partId: groupMembers.partId, name: partGroups.name })
      .from(groupMembers)
      .innerJoin(partGroups, eq(partGroups.id, groupMembers.groupId))
      .where(and(inArray(groupMembers.partId, rows.map((p) => p.id)), isNotNull(partGroups.machine)))
      .limit(1);
    if (taken.length) return { error: `A part you picked is already in ${taken[0].name}. Refresh and pick again.` };
    // Checked again as they are now: someone may have finished or changed one since.
    const now = check(await tx.select().from(parts).where(inArray(parts.id, rows.map((p) => p.id))).orderBy(asc(parts.id)).for("update"));
    if (now.error !== undefined) return { error: now.error };
    if (now.move.some((id) => !seen.move.includes(id))) return { error: MOVED_ON };
    const names = new Set((await tx.select({ name: partGroups.name }).from(partGroups).where(eq(partGroups.robotId, robotId))).map((g) => g.name));
    const made: string[] = [];
    const batches: string[] = [];
    for (const list of now.byStock.values()) {
      let name = base;
      for (let n = 2; names.has(name); n++) name = `${base} (${n})`;
      names.add(name);
      made.push(name);
      const [group] = await tx.insert(partGroups).values({ robotId, name, machine: machine.id, ...given.data }).returning({ id: partGroups.id });
      batches.push(group.id);
      await tx.insert(groupMembers).values(list.map((part) => ({ groupId: group.id, partId: part.id, keySnapshot: snapshot(part) })));
    }
    if (now.move.length) await applyPartChanges(now.move, { status: status ?? READY_STATUS, atProcess: true }, { memberId: member.id, via: "ui", tx });
    return { made, batches };
  });
  if ("error" in result) return result;
  if (given.data.madeBy && hand?.tell !== false) pushBatchesGivenLater(result.batches, member.id);
  refresh();
  const count = `${rows.length} part${rows.length === 1 ? "" : "s"}`;
  return { batches: result.batches, message: result.made.length === 1 ? `Created ${result.made[0]} with ${count}.` : `Created ${result.made.length} batches, one per stock, with ${count}.` };
}

const takenBy = (name: string) => `${name} just took this batch.`;

// Work mode's "I'm on it" (Harel, 2026-12-24): whoever presses becomes the batch's maker and its
// waiting parts go In process at the process they are at, saved together. A batch already being made
// only changes hands. Checked under a lock: `seen` is the maker the member's screen showed, and a
// phone still showing the batch after someone else took it changes nothing.
export async function startFabBatch(groupId: string, seen: string | null): Promise<ActionResult> {
  const member = await requireCapability("work");
  if (!isUuid(groupId)) return { error: "Unknown batch." };
  const waitingIn = async (exec: Pick<typeof db, "select">, machine: string | null) => {
    const rows = await exec
      .select({ part: parts })
      .from(groupMembers)
      .innerJoin(parts, eq(parts.id, groupMembers.partId))
      .where(and(eq(groupMembers.groupId, groupId), isNull(parts.removedFromCadAt)));
    return batchWaiting(machine, rows.map((r) => r.part)).map((p) => p.id);
  };
  const [batch] = await db.select().from(partGroups).where(eq(partGroups.id, groupId));
  if (!batch?.machine || areaOfMachine(batch.machine)) return { error: "That isn't a fab batch." };
  const waiting = await waitingIn(db, batch.machine);
  const denied = waiting.length ? await statusChangeDenied(waiting, { status: IN_PROCESS_STATUS }) : null;
  if (denied) return { error: denied };
  const error = await db.transaction(async (tx) => {
    const [group] = await tx.select().from(partGroups).where(eq(partGroups.id, groupId)).for("update");
    if (!group) return "That batch was deleted.";
    if (group.madeBy && group.madeBy !== seen && group.madeBy !== member.name) return takenBy(group.madeBy);
    const ids = await waitingIn(tx, group.machine);
    await tx.update(partGroups).set({ madeBy: member.name }).where(eq(partGroups.id, groupId));
    if (ids.length) await applyPartChanges(ids, { status: IN_PROCESS_STATUS, atProcess: true }, { memberId: member.id, via: "ui", tx });
    return null;
  });
  if (!error) await gatherAfter(batch.robotId, member.name);
  refresh();
  return error ? { error } : {};
}

// What the member is making of one material becomes one batch (Harel, 2026-12-30). The parts are
// already theirs, so a failure here is only reported: the next "I'm on it" or visit does it.
const gatherAfter = (robotId: string, maker: string) => gatherMine(robotId, maker).catch((e) => (reportError("gather batches", e), false));

// Work mode asks this when "You're making" still shows several batches of one material: parts taken
// before they were put together, or handed over in Plan.
export async function gatherMyBatches(robotId: string): Promise<ActionResult> {
  const member = await requireCapability("work");
  if (!isUuid(robotId)) return { error: "Unknown robot." };
  if (await gatherAfter(robotId, member.name)) refresh();
  return {};
}

// "I'm on it" on parts nobody batched for the machine they are at: a loose part, or a batch's parts
// that moved on to their next machine (`fromGroups`, whose most urgent priority they keep), or several of
// both, the rest offered after "I'm on it" (Harel, 2026-12-30 / 2026-12-31). They become a batch of the
// member's own, so its time, its sheet and who is on it are kept like any other's.
export async function takeFabParts(robotId: string, partIds: string[], fromGroups: string | string[] | null): Promise<ActionResult> {
  const member = await requireCapability("work");
  const fromIds = [...new Set(Array.isArray(fromGroups) ? fromGroups : fromGroups ? [fromGroups] : [])];
  if (!isUuid(robotId) || fromIds.some((id) => !isUuid(id))) return { error: "Unknown batch." };
  const ids = [...new Set(partIds)];
  if (!ids.length || (await robotParts(robotId, ids)).length !== ids.length) return { error: "Choose parts from this robot." };
  const denied = await statusChangeDenied(ids, { status: IN_PROCESS_STATUS });
  if (denied) return { error: denied };
  const error = await db.transaction(async (tx) => {
    // The robot, then the batch, then the parts, as every fab move locks them.
    await tx.select({ id: robots.id }).from(robots).where(eq(robots.id, robotId)).for("update");
    const from = fromIds.length ? await tx.select().from(partGroups).where(and(inArray(partGroups.id, fromIds), eq(partGroups.robotId, robotId))).orderBy(asc(partGroups.id)).for("no key update") : [];
    const now = await tx.select().from(parts).where(and(inArray(parts.id, ids), isNull(parts.removedFromCadAt))).orderBy(asc(parts.id)).for("update");
    const machine = getMachine(now[0] ? (statusMachine(now[0]) ?? "") : "");
    if (now.length !== ids.length || !machine || areaOfMachine(machine.id) || now.some((p) => !fabStage(p) || isMidQa(p))) return MOVED_ON;
    const refused = fabBatchRefusal(machine, now);
    if (refused) return refused;
    const inBatches = await tx
      .select({ groupId: partGroups.id, name: partGroups.name, madeBy: partGroups.madeBy })
      .from(groupMembers)
      .innerJoin(partGroups, eq(partGroups.id, groupMembers.groupId))
      .where(and(inArray(groupMembers.partId, ids), isNotNull(partGroups.machine)));
    const other = inBatches.find((b) => !from.some((f) => f.id === b.groupId));
    if (other) return other.madeBy && other.madeBy !== member.name ? `${other.madeBy} just took it.` : `It's already in ${other.name}. Refresh and look again.`;
    if (from.length) {
      if (from.some((f) => f.machine === machine.id)) return MOVED_ON;
      await tx.delete(groupMembers).where(and(inArray(groupMembers.groupId, from.map((f) => f.id)), inArray(groupMembers.partId, ids)));
    }
    const priority = PRIORITIES.find((p) => from.some((f) => f.priority === p));
    const names = new Set((await tx.select({ name: partGroups.name }).from(partGroups).where(eq(partGroups.robotId, robotId))).map((g) => g.name));
    const base = fabBatchName(machine.name);
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base} (${n})`;
    const [group] = await tx.insert(partGroups).values({ robotId, name, machine: machine.id, madeBy: member.name, ...(priority && { priority }) }).returning({ id: partGroups.id });
    await tx.insert(groupMembers).values(now.map((p) => ({ groupId: group.id, partId: p.id, keySnapshot: snapshot(p) })));
    const waiting = now.filter(isWaiting).map((p) => p.id);
    if (waiting.length) await applyPartChanges(waiting, { status: IN_PROCESS_STATUS, atProcess: true }, { memberId: member.id, via: "ui", tx });
    return null;
  });
  if (!error) await gatherAfter(robotId, member.name);
  refresh();
  return error ? { error } : {};
}

// Dragging cards onto a fab batch on To Fab: they join it (leaving the batch they came from) and
// take its status, when it's one a newcomer takes (JOIN_STATUSES; an older page may send any).
export async function moveToFabBatch(groupId: string, partIds: string[], fromGroupId: string | null, picked: string | null): Promise<ActionResult> {
  const member = await requireCapability("work");
  if (!isUuid(groupId) || (fromGroupId && !isUuid(fromGroupId))) return { error: "Unknown fab." };
  const asked = picked ? plainStatus(picked) : null;
  if (picked && !asked) return { error: "Unknown status." };
  const status = asked && JOIN_STATUSES.includes(asked) ? asked : null;
  const [group] = await db.select().from(partGroups).where(eq(partGroups.id, groupId));
  if (!group) return { error: "Unknown fab." };
  const machine = group.machine ? getMachine(group.machine) : null;
  if (!machine) return { error: "That isn't a fab batch." };
  const rows = await robotParts(group.robotId, partIds);
  if (!rows.length) return { error: "Choose parts from this robot." };
  const ids = rows.map((p) => p.id);
  // The same checks as Fab (createFabBatch): each joining part at the batch's machine now, with a
  // material, one stock with the parts already in it, and no part in two fab batches.
  const refusal = async (exec: Pick<typeof db, "select">) => {
    const already = await exec
      .select({ part: parts })
      .from(groupMembers)
      .innerJoin(parts, eq(parts.id, groupMembers.partId))
      .where(and(eq(groupMembers.groupId, groupId), isNull(parts.removedFromCadAt)));
    const joining = await exec.select().from(parts).where(inArray(parts.id, ids));
    const newcomers = joining.filter((p) => !already.some((r) => r.part.id === p.id));
    return (
      fabBatchRefusal(
        machine,
        newcomers,
        already.map((r) => r.part).filter((p) => !ids.includes(p.id)),
      ) ?? (areaOfMachine(machine.id) ? null : notBatchable(newcomers, true))
    );
  };
  const refused = await refusal(db);
  if (refused) return { error: refused };
  const denied = status ? await statusChangeDenied(ids, { status }) : null;
  if (denied) return { error: denied };
  // The move and the status change save together, so a failure never leaves parts in the new
  // batch with their old status. The robot is locked like Fab's, so a part can't land in two batches.
  const result = await db.transaction(async (tx) => {
    await tx.select({ id: robots.id }).from(robots).where(eq(robots.id, group.robotId)).for("update");
    // Both batches before their parts, as every part edit does (fab/batchTimes.ts).
    await tx.select({ id: partGroups.id }).from(partGroups).where(inArray(partGroups.id, [groupId, ...(fromGroupId ? [fromGroupId] : [])])).orderBy(asc(partGroups.id)).for("no key update");
    const taken = await tx
      .select({ partId: groupMembers.partId, name: partGroups.name })
      .from(groupMembers)
      .innerJoin(partGroups, eq(partGroups.id, groupMembers.groupId))
      .where(
        and(
          inArray(groupMembers.partId, ids),
          isNotNull(partGroups.machine),
          sql`${partGroups.id} not in (${sql.join([groupId, ...(fromGroupId ? [fromGroupId] : [])].map((g) => sql`${g}::uuid`), sql`, `)})`,
        ),
      )
      .limit(1);
    if (taken.length) return { error: `A part you picked is already in ${taken[0].name}. Refresh and pick again.` };
    // Checked again with the parts locked: someone may have finished or changed one since.
    await tx.select({ id: parts.id }).from(parts).where(inArray(parts.id, ids)).orderBy(asc(parts.id)).for("update");
    const now = await refusal(tx);
    if (now) return { error: now };
    if (fromGroupId && fromGroupId !== groupId) {
      await tx.delete(groupMembers).where(and(eq(groupMembers.groupId, fromGroupId), inArray(groupMembers.partId, ids)));
    }
    await tx
      .insert(groupMembers)
      .values(rows.map((p) => ({ groupId, partId: p.id, keySnapshot: snapshot(p) })))
      .onConflictDoNothing();
    if (status) await applyPartChanges(ids, { status, atProcess: true }, { memberId: member.id, via: "ui", tx });
    return null;
  });
  if (result) return result;
  refresh();
  return { message: `Added ${rows.length} part${rows.length === 1 ? "" : "s"} to ${group.name}.` };
}
