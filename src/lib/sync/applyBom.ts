import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { importSetup } from "@/config/autoSetup";
import { OLD_FOLDER } from "@/config/robotFolders";
import { db, schema } from "@/db";
import { movedKeys } from "@/lib/assembly/rekey";
import { rekeySteps } from "@/lib/assembly/rekeySteps";
import { partKey as modelKey } from "@/lib/model/assembly";
import { partKey, type BomRow } from "@/lib/onshape/bom";
import { COTS_ORDERED } from "@/config/cots";
import { usageOf } from "@/lib/data/inventory";
import { categoryOf, getCategory } from "@/lib/inventory/categories";
import { planPartUpdate } from "@/lib/parts/changes";
import { moreToMake, planMerge } from "./merge";

const { parts, partHistory, inventoryItems, robots, systems } = schema;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type BomApplied = {
  added: string[];
  updated: number;
  removed: string[];
  relinked: string[];
  restored: string[];
  newIds: string[];
  // Each row's part: partKey(row) → part id, for inserted and matched parts alike.
  idByRow: Map<string, string>;
  removedIds: string[];
};

// CAD asks for more of a bought part that was In Stock (Harel, 2026-12-29): when its shelf can't cover the
// rest, it goes back to the Order List. The ones it had stay its own (taken), so it orders only what's
// missing; a part with no item keeps them as its own count, which arriving puts on its new item's shelf. A
// sheet item's share isn't known, and a robot in the Old folder isn't counted: those keep the note.
async function orderTheRest(tx: Tx, grown: Map<string, number>, now: Date) {
  const found = await tx
    .select({ part: parts, folder: robots.folder })
    .from(parts)
    .innerJoin(systems, eq(systems.id, parts.systemId))
    .innerJoin(robots, eq(robots.id, systems.robotId))
    .where(inArray(parts.id, [...grown.keys()]));
  const rows = found.flatMap((r) => (r.folder === OLD_FOLDER ? [] : [r.part]));
  const { items, cats, usage } = await usageOf([...new Set(rows.flatMap((r) => r.inventoryItemId ?? []))], tx);
  const history: { partId: string; field: string; oldValue: unknown; newValue: unknown }[] = [];
  for (const part of rows) {
    const had = grown.get(part.id)!;
    const item = items.find((i) => i.id === part.inventoryItemId);
    if (item && (item.station || getCategory(cats, categoryOf(item, cats))?.sheet)) continue;
    const covered = item ? usage.get(item.id)?.coveredOf.get(part.id) : Math.max(part.stockCount, had);
    if (covered === undefined || covered >= part.quantity) continue;
    const { set, history: changed } = planPartUpdate(part, { status: COTS_ORDERED, orderQty: null, ...(item ? { takenQty: had } : { stockCount: covered }) }, "sync");
    await tx.update(parts).set({ ...set, cotsInStockAt: null, cotsClearedAt: null, stageAt: now }).where(eq(parts.id, part.id));
    history.push(...changed.map((h) => ({ partId: part.id, ...h })));
  }
  return history;
}

// A part's shape fingerprint is looked up by Part Studio + partId (its name can change).
export const sigKey = (p: { sourceDid: string | null; sourceEid: string | null; onshapePartId: string | null }) =>
  `${p.sourceDid}|${p.sourceEid}|${p.onshapePartId}`;

// Merges BOM rows into a system's parts (Update BOM's merge rules, plan §4) inside the caller's
// transaction: inserts new parts, refreshes Onshape fields and identity, hides parts missing
// from the BOM. `sigs` gives each part's shape fingerprint (by sigKey) to keep as committed;
// `partSigs` the committed shape (by part id) of parts that had none stored yet. With `only`
// (partKeys), just those parts are inserted, updated or hidden; parts in `skip` (ids) are left
// as they are.
export async function applyBomRows(
  tx: Tx,
  systemId: string,
  rows: BomRow[],
  {
    memberId,
    batchId,
    sigs = {},
    partSigs = {},
    only,
    skip,
  }: {
    memberId: string;
    batchId: string;
    sigs?: Record<string, string>;
    partSigs?: Record<string, string>;
    only?: Set<string>;
    skip?: Set<string>;
  },
): Promise<BomApplied> {
  // Locked in the order every other save locks parts (parts/apply.ts), so the two can't wait on each other.
  const rowsNow = await tx.select().from(parts).where(eq(parts.systemId, systemId)).orderBy(asc(parts.id)).for("update");
  const existing = rowsNow.map((p) => ({ ...p, shapeSig: p.shapeSig ?? partSigs[p.id] ?? null }));
  const plan = planMerge(existing, rows, (r) => sigs[sigKey(r)]);
  const byId = new Map(existing.map((p) => [p.id, p]));
  if (only) {
    plan.insert = plan.insert.filter((r) => only.has(partKey(r)));
    plan.update = plan.update.filter((u) => only.has(partKey(u.identity)));
    plan.remove = plan.remove.filter((id) => only.has(partKey(byId.get(id)!)));
  }
  if (skip?.size) {
    plan.update = plan.update.filter((u) => !skip.has(u.id));
    plan.remove = plan.remove.filter((id) => !skip.has(id));
  }
  const now = new Date();
  const result: BomApplied = {
    added: plan.insert.map((r) => r.onshapeName),
    updated: 0,
    removed: plan.remove.map((id) => byId.get(id)?.onshapeName ?? id),
    relinked: [],
    restored: [],
    newIds: [],
    idByRow: new Map(),
    removedIds: plan.remove,
  };

  if (plan.insert.length) {
    // A new part parseBom set up from its material (a PLA part on the Bambu) is linked to that
    // material's filament item; the item's name stays its material on later syncs.
    const autoOf = (r: BomRow) => {
      const a = importSetup(r.material, r.onshapeMaterial);
      return a && r.process1 === a.process1 && !r.process2 ? a : undefined;
    };
    const filament = plan.insert.some(autoOf) ? await filamentItems(tx) : [];
    const inserted = await tx
      .insert(parts)
      .values(
        plan.insert.map((r) => {
          const a = autoOf(r);
          const item = a && filamentFor(a.material, filament);
          return {
          systemId,
          sourceDid: r.sourceDid,
          sourceWid: r.sourceWid,
          sourceWvm: r.sourceWvm,
          sourceEid: r.sourceEid,
          onshapePartId: r.onshapePartId,
          onshapeName: r.onshapeName,
          partNumber: r.partNumber,
          description: r.description,
          material: item?.name ?? r.material,
          inventoryItemId: item?.id ?? null,
          overriddenFields: item ? ["material"] : [],
          quantity: r.quantity,
          process1: r.process1,
          // Onshape's Process 2 is the first added process (Harel, 2026-11-20).
          addedProcesses: r.process2 ? [{ machine: r.process2, done: 0, qa: false, qaDone: false }] : [],
          // A part with a process is made in-house; without one nobody has said yet (Undefined).
          classification: r.process1 || r.process2 ? ("inhouse" as const) : ("undefined" as const),
          geometry: r.onshapeMaterial ? { onshapeMaterial: r.onshapeMaterial } : null,
          shapeSig: sigs[sigKey(r)] ?? null,
          lastModifiedBy: memberId,
          };
        }),
      )
      .returning({ id: parts.id });
    inserted.forEach((p, i) => {
      result.newIds.push(p.id);
      result.idByRow.set(partKey(plan.insert[i]), p.id);
    });
  }

  const history: (typeof partHistory.$inferInsert)[] = [];
  const grown = new Map<string, number>(); // bought parts CAD asks more of than they were In Stock with → that amount
  for (const u of plan.update) {
    const part = byId.get(u.id)!;
    // A finished part whose CAD quantity went up goes back to the shop for the extra pieces.
    const reopen = moreToMake(part, u.changes);
    if (reopen && part.classification === "cots") grown.set(part.id, part.quantity);
    const { set, history: changed } = planPartUpdate(part, reopen ? { ...u.changes, ...reopen } : u.changes, "sync");
    // A part nobody had typed that now has a process from Onshape (a PLA part on the Bambu) is made in-house.
    if (part.classification === "undefined" && (set.process1 || set.addedProcesses?.length)) {
      set.classification = "inhouse";
      changed.push({ field: "classification", oldValue: "undefined", newValue: "inhouse" });
    }
    if (changed.length) result.updated++;
    if (u.relinked) result.relinked.push(u.identity.onshapeName);
    if (u.restore) result.restored.push(u.identity.onshapeName);
    result.idByRow.set(partKey(u.identity), u.id);
    const sig = sigs[sigKey(u.identity)];
    const geometry = { ...(part.geometry ?? {}), onshapeMaterial: u.onshapeMaterial ?? undefined };
    // Most parts of a sync are as they were: nothing to write for them (a sync of a big system
    // used to be one UPDATE per part).
    const same =
      !changed.length &&
      !reopen &&
      (!part.removedFromCadAt || !!part.dismissedAt) &&
      (!sig || sig === part.shapeSig) &&
      (part.geometry?.onshapeMaterial ?? null) === (u.onshapeMaterial ?? null) &&
      Object.entries(u.identity).every(([k, v]) => (part as Record<string, unknown>)[k] === v);
    if (same) continue;
    await tx
      .update(parts)
      .set({
        ...set,
        ...u.identity,
        geometry,
        removedFromCadAt: part.dismissedAt ? part.removedFromCadAt : null,
        ...(reopen && part.classification === "inhouse" ? { fabFinishedAt: null } : {}),
        ...(sig ? { shapeSig: sig } : {}),
        ...(changed.length ? { lastModifiedAt: now, lastModifiedBy: memberId } : {}),
      })
      .where(eq(parts.id, u.id));
    history.push(...changed.map((h) => ({ partId: u.id, ...h, memberId, via: "sync" as const, batchId })));
  }
  if (grown.size) history.push(...(await orderTheRest(tx, grown, now)).map((h) => ({ ...h, memberId, via: "sync" as const, batchId })));
  // A part Onshape gave another id is still the same part: its assembly steps follow it. The parts
  // looked at are those in the BOM after this, spare copies aside (they keep their part's old key).
  const nowOf = new Map(plan.update.map((u) => [u.id, u.identity]));
  const leaving = new Set(plan.remove);
  const keyOf = (p: { sourceDid: string | null; sourceEid: string | null; onshapePartId: string | null }) =>
    p.sourceDid && p.sourceEid && p.onshapePartId ? modelKey(p.sourceDid, p.sourceEid, p.onshapePartId) : null;
  const staying = existing.filter((p) => !p.isManual && (nowOf.has(p.id) || (!p.removedFromCadAt && !leaving.has(p.id))));
  await rekeySteps(tx, systemId, movedKeys(staying.map((p) => ({ was: keyOf(p), now: keyOf(nowOf.get(p.id) ?? p) }))));
  // The whole sync's history in a few inserts, not one per part.
  for (let i = 0; i < history.length; i += 500) await tx.insert(partHistory).values(history.slice(i, i + 500));

  // A dismissed part that left CAD is simply a removed one now.
  if (!only) {
    const inBom = new Set(plan.update.map((u) => u.id));
    const gone = existing.filter((p) => p.dismissedAt && !inBom.has(p.id) && !skip?.has(p.id)).map((p) => p.id);
    if (gone.length) await tx.update(parts).set({ dismissedAt: null }).where(inArray(parts.id, gone));
  }
  if (plan.remove.length) {
    await tx
      .update(parts)
      .set({ removedFromCadAt: now })
      .where(and(inArray(parts.id, plan.remove), eq(parts.isManual, false)));
  }
  return result;
}

type Filament = { id: string; name: string; material: string };

async function filamentItems(tx: Tx): Promise<Filament[]> {
  const rows = await tx.select({ id: inventoryItems.id, name: inventoryItems.name, specs: inventoryItems.specs }).from(inventoryItems).where(eq(inventoryItems.category, "filament"));
  return rows.map((r) => ({ id: r.id, name: r.name, material: r.specs.material ?? "" }));
}

// The filament item of a material: one named just that ("PLA") first, then one whose material
// spec is it, then one with it in its name.
function filamentFor(material: string, items: Filament[]): Filament | undefined {
  const re = new RegExp(`\\b${material}\\b`, "i");
  const low = material.toLowerCase();
  return (
    items.find((i) => i.name.trim().toLowerCase() === low) ??
    items.find((i) => i.material.toLowerCase() === low) ??
    items.find((i) => re.test(i.name))
  );
}
