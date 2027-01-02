"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { hasSpares } from "@/config/robotKinds";
import { revalidatePath } from "next/cache";
import { REFRESH } from "@/config/refresh";
import { z } from "zod";
import { COTS_PROCESS, MACHINES } from "@/config/machines";
import { db, schema } from "@/db";
import { requireMember } from "@/lib/auth";
import { partChangesCapability, statusDenied } from "@/components/shell/mode";
import { checkCapability, getMode, requireCapability, statusChangeDenied } from "@/lib/mode";
import { fabricateSpare as makeSpare } from "@/lib/parts/spares";
import { areaOf } from "@/lib/status";
import { OnshapeError } from "@/lib/onshape/client";
import { MERGE_PREFIX, isMergeId } from "@/lib/merges/merge";
import { mergesOfParts } from "@/lib/merges/of";
import { mergeMembers, updateMerged } from "@/lib/merges/update";
import { applyMemberChanges } from "@/lib/parts/runOut";
import { isCounterOnly, type PartChanges } from "@/lib/parts/changes";
import { partChangesSchema } from "@/lib/parts/changesSchema";
import { settleSuggestedLink, suggestPickedParts } from "@/lib/review/review";
import { refreshSystem } from "@/lib/sync/refresh";
import { updateBomFromOnshape } from "@/lib/sync/updateBom";
import { fileKeysFor } from "@/lib/storage/cleanup";
import { checkUpload, PHOTO_MAX_BYTES, presignUpload, StorageNotConfiguredError } from "@/lib/storage/r2";
import { takeUpload, UPLOAD_CAP_REACHED } from "@/lib/storage/uploadCap";
import { startSize } from "@/lib/storage/uploads";
import { deleteToTrash } from "@/lib/trash";
import { CREATED } from "@/lib/parts/undo";
import { dismissPart } from "@/lib/parts/dismiss";
import { currentVisit } from "@/lib/visits";
import { randomUUID } from "node:crypto";
import { isUuid } from "@/lib/uuid";
import { getPart } from "@/lib/data/parts";

export type ActionResult = { error?: string; message?: string };

// A photo of why a part goes to Reproduction or Secondary Production: a presigned PUT for the browser's
// shrunk JPEG, signed for its exact size. Whoever may set those statuses may take one.
export async function startNotePhoto(size?: number): Promise<{ url: string; key: string } | { error: string }> {
  const member = await requireCapability("work");
  const sized = startSize(size, PHOTO_MAX_BYTES);
  if ("error" in sized) return sized;
  if (!(await takeUpload(member.id, sized.bytes))) return { error: UPLOAD_CAP_REACHED };
  try {
    const key = `notes/photos/${randomUUID()}.jpg`;
    return { url: await presignUpload(key, sized.bytes), key };
  } catch (err) {
    if (err instanceof StorageNotConfiguredError) return { error: err.message };
    throw err;
  }
}
const photoDenied = async (changes: PartChanges) => (changes.notePhoto ? checkUpload(changes.notePhoto, PHOTO_MAX_BYTES) : null);

// A part's details window, opened in place from another page (an inventory item's Needed by).
export async function loadPartWindow(partId: string) {
  const member = await requireMember();
  if (!isUuid(partId)) return null;
  const found = await getPart(partId);
  return found && { part: found.part, robotId: found.robotId, isAdmin: member.isAdmin };
}

// `opts.quiet`: the page shows the change itself and refreshes after a burst of taps
// (usePartSave), so a counter-only save skips the re-render. Other members read fresh data on their
// next navigation or refresh either way (the data cache follows `data_versions`).
export async function updatePart(partId: string, changes: unknown, opts?: { quiet?: boolean }): Promise<ActionResult> {
  await requireMember();
  const parsed = partChangesSchema.safeParse(changes);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  // Status, machines, material and counts are any team's; other fields need Edit mode.
  const { member, error } = await checkCapability(partChangesCapability(parsed.data));
  if (error !== undefined) return { error };
  const ids = isMergeId(partId) ? await expandMerges([partId]) : [partId];
  // The Release bar with one part (it alone sends ifUnreleased), else a part's own status menu,
  // where the CAD Team's Released goes through the release checklist.
  const denied = (await statusChangeDenied(ids, parsed.data, { release: parsed.data.ifUnreleased ? "bar" : "menu" })) ?? (await spareDenied(ids, parsed.data)) ?? (await photoDenied(parsed.data));
  if (denied) return { error: denied };
  if (isMergeId(partId)) return updateMergedRow(partId.slice(MERGE_PREFIX.length), parsed.data, member.id);
  if (!isUuid(partId)) return { error: "Unknown part." };
  const { message } = await applyMemberChanges([{ id: partId, changes: parsed.data }], member.id);
  if (opts?.quiet === true && isCounterOnly(parsed.data)) return {};
  revalidatePath("/robots", "layout");
  return { message };
}

// Need spare is Robot A's only (Harel, 2026-12-13), and never on a spare copy itself.
async function spareDenied(partIds: string[], changes: PartChanges): Promise<string | null> {
  if (changes.spareQty === undefined) return null;
  const ids = partIds.filter(isUuid);
  if (!ids.length) return null;
  const rows = await db
    .select({ kind: schema.robots.kind, spareOf: schema.parts.spareOf })
    .from(schema.parts)
    .leftJoin(schema.systems, eq(schema.systems.id, schema.parts.systemId))
    .leftJoin(schema.robots, eq(schema.robots.id, sql`coalesce(${schema.systems.robotId}, ${schema.parts.robotId})`))
    .where(inArray(schema.parts.id, ids));
  if (rows.some((r) => r.spareOf)) return "A spare copy can't need spares of its own.";
  if (rows.some((r) => !hasSpares(r.kind))) return "Only Robot A's parts take spares.";
  return null;
}

// A card's suggested inventory link (the Link tag on its thumbnail): Link takes it off To Review
// (the card links the part itself), ✕ rejects it so it isn't suggested again.
export async function settleLinkSuggestion(partIds: string[], itemId: string, accept: boolean): Promise<ActionResult> {
  const member = await requireCapability("work");
  const ids = partIds.filter(isUuid);
  if (!ids.length || !isUuid(itemId)) return { error: "Unknown part." };
  await settleSuggestedLink(ids, itemId, accept, member.id);
  revalidatePath("/", "layout");
  return {};
}

const machine = z.union([z.literal(""), z.enum(MACHINES.map((m) => m.id) as [string, ...string[]])]);
// Process 1 may be COTS (bought, then QA, then its added processes).
const process1 = z.union([machine, z.literal(COTS_PROCESS)]);

const manualPart = z.object({
  name: z.string().trim().min(1, "Part name is required."),
  quantity: z.coerce.number().int().min(0),
  itemId: z.union([z.literal(""), z.uuid()]).default(""), // the inventory item the part is
  inventoryItemId: z.union([z.literal(""), z.uuid()]).default(""), // the one it's made from
  material: z.string().trim().default(""), // a general material, when no item is picked
  description: z.string().trim().default(""),
  process1: process1.default(""),
  process2: machine.default(""), // the first added process
});

export async function addManualPart(
  systemId: string,
  _: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const member = await requireCapability("shape");
  if (!isUuid(systemId)) return { error: "Unknown system." };
  const parsed = manualPart.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  const orNull = (v: string) => v || null;
  // The material is an inventory item (the part keeps its name too), or a general material by name.
  const [item] = d.inventoryItemId
    ? await db.select({ id: schema.inventoryItems.id, name: schema.inventoryItems.name }).from(schema.inventoryItems).where(eq(schema.inventoryItems.id, d.inventoryItemId))
    : [];
  // The part is an inventory item, picked by name (Harel, 2026-12-27): a bought part linked to it,
  // with its links and price, as Inventory's "Add to a BOM" makes it.
  const [bought] = d.itemId ? await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, d.itemId)) : [];
  if (d.itemId && !bought) return { error: "That item isn't in the inventory any more. Search again." };
  const name = bought?.name ?? d.name;
  // Recorded like an edit, so it shows in Recent actions and Undo moves it to Recently deleted.
  const visit = await currentVisit();
  await db.transaction(async (tx) => {
  const [part] = await tx.insert(schema.parts).values({
    systemId,
    isManual: true,
    displayName: name,
    quantity: d.quantity,
    ...(bought
      ? { classification: "cots" as const, classSource: "manual" as const, inventoryItemId: bought.id, cotsLinks: bought.cotsLinks, unitPrice: bought.price }
      : {
          material: item?.name ?? orNull(d.material),
          inventoryItemId: item?.id ?? null,
          description: orNull(d.description),
          process1: orNull(d.process1),
          addedProcesses: d.process2 ? [{ machine: d.process2, done: 0, qa: false, qaDone: false }] : [],
        }),
    lastModifiedBy: member.id,
  }).returning({ id: schema.parts.id });
    await tx.insert(schema.partHistory).values({ partId: part.id, field: CREATED, oldValue: null, newValue: name, memberId: member.id, via: "ui", batchId: randomUUID(), visitId: visit?.id, page: visit?.page });
  });
  revalidatePath("/robots", "layout");
  if (bought) revalidatePath("/cots", "layout");
  return {};
}

// Robot A's "Fabricate spare?" (Harel, 2026-12-13): a released spare copy of an in-stock part that
// needs spares (lib/parts/spares.ts). Whoever may release the part may press it.
export async function fabricateSpare(partId: string): Promise<ActionResult> {
  const member = await requireCapability("work");
  if (!isUuid(partId)) return { error: "Unknown part." };
  const [row] = await db
    .select({ part: schema.parts, kind: schema.robots.kind })
    .from(schema.parts)
    .leftJoin(schema.systems, eq(schema.systems.id, schema.parts.systemId))
    .leftJoin(schema.robots, eq(schema.robots.id, sql`coalesce(${schema.systems.robotId}, ${schema.parts.robotId})`))
    .where(eq(schema.parts.id, partId));
  if (!row) return { error: "Unknown part." };
  if (!hasSpares(row.kind)) return { error: "Only Robot A's parts take spares." };
  const area = areaOf(row.part);
  const denied = statusDenied(await getMode(), "Released", { cots: row.part.classification === "cots", factory: area === "factory", print: area === "print" });
  if (denied) return { error: denied };
  const made = await makeSpare(partId, member.id);
  if ("error" in made) return { error: made.error };
  revalidatePath("/robots", "layout");
  revalidatePath("/cots", "layout");
  return {};
}

// Only manual parts can be deleted; Onshape parts come back on the next sync.
// Kept in Recently deleted (Settings) for 30 days.
export async function deleteManualPart(partId: string): Promise<ActionResult> {
  const member = await requireCapability("manage");
  if (!isUuid(partId)) return { error: "Unknown part." };
  const where = and(eq(schema.parts.id, partId), eq(schema.parts.isManual, true))!;
  const [part] = await db.select({ name: schema.parts.displayName, onshapeName: schema.parts.onshapeName }).from(schema.parts).where(where);
  if (part) {
    const fileKeys = await fileKeysFor({ partId });
    const label = part.name ?? part.onshapeName ?? "Manual part";
    await db.transaction((tx) => deleteToTrash(tx, { kind: "part", label, root: schema.parts, where, memberId: member.id, fileKeys }));
  }
  revalidatePath("/robots", "layout");
  revalidatePath("/cots", "layout");
  return {};
}

export type SyncResult = { error?: string; message?: string };

export async function syncSystem(systemId: string): Promise<SyncResult> {
  const member = await requireCapability("sync");
  if (!isUuid(systemId)) return { error: "Unknown system." };
  if (!member.onshapeConnected) return { error: "Connect your Onshape account first (Profile → Connect Onshape)." };
  try {
    const s = await updateBomFromOnshape(systemId, member.id, { force: true });
    // Thumbnails come next, from the button (POST /api/systems/[id]/thumbnails), which has
    // more time than this action.
    revalidatePath("/robots", "layout");
    const parts = [`${s.added.length} added`, `${s.updated} updated`, `${s.removed.length} removed from CAD`];
    const warning = s.unknownMachines.length
      ? ` Unknown machines in Onshape: ${s.unknownMachines.join(", ")}.`
      : "";
    if (s.skipped === "review")
      return {
        error: `Onshape's BOM leaves out ${s.removed.length} of this system's parts, so nothing was applied. Open Update System to check the changes and commit them if they're right.`,
      };
    if (s.skipped) return { message: `BOM is up to date (${s.calls} Onshape calls).` };
    return { message: `BOM updated as ${s.version}: ${parts.join(", ")} (${s.calls} Onshape calls).${warning}` };
  } catch (err) {
    if (err instanceof OnshapeError) return { error: err.message };
    throw err;
  }
}

// Called by an open system page every few minutes: checks Onshape for changes if the system
// is due (one call), on the viewer's account or else the system's refresh account (another
// connected member's when that one can't). New changes wait in the system's draft; `changed`
// tells the page to show them.
export async function refreshIfDue(systemId: string): Promise<{ changed: boolean }> {
  const member = await requireMember();
  if (!REFRESH.openPages || !isUuid(systemId)) return { changed: false };
  const [system] = await db
    .select({ refreshMemberId: schema.systems.refreshMemberId })
    .from(schema.systems)
    .where(eq(schema.systems.id, systemId));
  if (!system) return { changed: false };
  const accountId = member.onshapeConnected ? member.id : system.refreshMemberId;
  const r = await refreshSystem(systemId, accountId, Date.now() + 45_000);
  if (r?.changed) revalidatePath("/robots", "layout");
  return { changed: !!r?.changed };
}

// Bulk edit and Kanban moves: the same changes on many parts, one history batch.
export async function updateParts(ids: string[], changes: unknown): Promise<ActionResult> {
  await requireMember();
  const partIds = await expandMerges(ids);
  if (!partIds.length || partIds.some((id) => !isUuid(id))) return { error: "Unknown part." };
  const parsed = partChangesSchema.safeParse(changes);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { member, error } = await checkCapability(partChangesCapability(parsed.data));
  if (error !== undefined) return { error };
  // The Release bar (it alone sends ifUnreleased) asks for the release checklist in every mode.
  const denied = (await statusChangeDenied(partIds, parsed.data, parsed.data.ifUnreleased ? { release: "bar" } : {})) ?? (await spareDenied(partIds, parsed.data)) ?? (await photoDenied(parsed.data));
  if (denied) return { error: denied };
  const { message } = await applyMemberChanges(partIds.map((id) => ({ id, changes: parsed.data })), member.id);
  revalidatePath("/robots", "layout");
  return { message };
}

// The system page's Suggest mode: fresh setup suggestions plus auto-link on the picked parts
// (set up or not), each waiting in To Review for Approve or Reject.
export async function suggestParts(ids: string[]): Promise<ActionResult> {
  const member = await requireCapability("review");
  const partIds = [...new Set(await expandMerges(ids))];
  if (!partIds.length || partIds.some((id) => !isUuid(id))) return { error: "Unknown part." };
  const { checked, suggested, linked, blind } = await suggestPickedParts(partIds, member.id);
  revalidatePath("/robots", "layout");
  // Parts with nothing to read need the robot's 3D model (Harel, 2026-11-06).
  const needModel = blind
    ? ` ${blind} part${blind === 1 ? " has" : "s have"} no Onshape material or 3D measurement: press Update 3D model on the robot page, then Suggest again.`
    : "";
  if (!suggested && !linked) return { message: `Nothing new to suggest for ${checked === 1 ? "this part" : `these ${checked} parts`}.${needModel}` };
  return {
    message:
      `Suggested a new setup for ${suggested} of ${checked} part${checked === 1 ? "" : "s"}.` +
      (linked ? ` ${linked} inventory ${linked === 1 ? "link" : "links"} to approve.` : "") +
      " They wait in AI review for Approve or Reject." +
      needModel,
  };
}

// ---------- Merge parts (ref §3) ----------

// Bulk edits and groups act on a merged row's members.
async function expandMerges(ids: string[]) {
  const out: string[] = [];
  for (const id of ids) {
    if (isMergeId(id)) out.push(...(await mergeMembers(id.slice(MERGE_PREFIX.length))).map((m) => m.id));
    else out.push(id);
  }
  return out;
}

async function updateMergedRow(mergeId: string, changes: PartChanges, memberId: string): Promise<ActionResult> {
  const result = await updateMerged(mergeId, changes, memberId);
  if (!result.error) revalidatePath("/robots", "layout");
  return result;
}

export async function mergeParts(systemId: string, name: string, ids: string[]): Promise<ActionResult> {
  await requireCapability("shape");
  if (!isUuid(systemId) || !name.trim()) return { error: "Give the merged part a name." };
  const picked = await expandMerges(ids);
  if (new Set(picked).size < 2 || picked.some((id) => !isUuid(id))) return { error: "Pick two or more parts to merge." };
  // A part picked by itself (Name collision window) that is in a merge brings the rest of it along.
  const inMerges = [...new Set((await mergesOfParts(picked)).values())];
  const partIds = [...new Set([...picked, ...(await Promise.all(inMerges.map((id) => mergeMembers(id)))).flat().map((m) => m.id)])];
  const rows = await db
    .select({ id: schema.parts.id })
    .from(schema.parts)
    .where(and(inArray(schema.parts.id, partIds), eq(schema.parts.systemId, systemId)));
  if (rows.length !== partIds.length) return { error: "Merge parts from one system." };
  await db.transaction(async (tx) => {
    // Merging merged rows folds them into the new merge.
    const old = await tx
      .delete(schema.mergeMembers)
      .where(inArray(schema.mergeMembers.partId, partIds))
      .returning({ mergeId: schema.mergeMembers.mergeId });
    if (old.length) await tx.delete(schema.merges).where(inArray(schema.merges.id, [...new Set(old.map((o) => o.mergeId))]));
    const [merge] = await tx.insert(schema.merges).values({ systemId, name: name.trim() }).returning({ id: schema.merges.id });
    await tx.insert(schema.mergeMembers).values(partIds.map((partId) => ({ mergeId: merge.id, partId })));
  });
  revalidatePath("/robots", "layout");
  return { message: `Merged ${partIds.length} parts.` };
}

// The Name collision window's Dismiss / Use again (Harel, 2026-12-23): admins and the CAD Team.
export async function setPartDismissed(partId: string, on: boolean): Promise<ActionResult> {
  const { member, error } = await checkCapability("shape");
  if (error !== undefined) return { error };
  if (!isUuid(partId)) return { error: "Unknown part." };
  if (!(await dismissPart(partId, on, member.id))) return { error: on ? "This part is already out of use." : "This part is already in use." };
  revalidatePath("/robots", "layout");
  return {};
}

export async function unmergeParts(mergeRowId: string): Promise<ActionResult> {
  await requireCapability("shape");
  const mergeId = mergeRowId.replace(MERGE_PREFIX, "");
  if (!isUuid(mergeId)) return { error: "Unknown merged part." };
  await db.delete(schema.merges).where(eq(schema.merges.id, mergeId));
  revalidatePath("/robots", "layout");
  return {};
}
