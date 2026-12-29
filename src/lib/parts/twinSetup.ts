import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { DrawingEdits } from "@/db/schema";
import { branchRobotLabel } from "@/config/robotKinds";
import { cachedQuery, cachedRows } from "@/lib/data/cache";
import { pictureKey } from "@/lib/drawing/extra";
import { robotNotOld } from "@/lib/robotFolders";
import { deleteObjects } from "@/lib/storage/cleanup";
import { copyObject, fileKey, storageConfigured } from "@/lib/storage/r2";
import { applyEachPartChanges } from "./apply";
import { planPartUpdate, type Plan } from "./changes";
import { isOnshapeDrawingKey } from "./files";
import { partsWithQa, readQaLines, writeQaLines } from "./qaCopy";
import { hasSetupToCopy, isTwinLink, matchTwinParts, setupToCopy, type SetupExtra } from "./twins";
import { COPIED_SETUP, type CopiedSetup } from "./undo";

// Copy Robot B's setup to Robot A (plan/onshape-branches.md, Harel 2026-12-16): finds a system's
// twin, works out what of its set-up parts can be copied (the offer on the panel home and the
// system page), and copies it as one batch. The matching and the per-part rules are in twins.ts.

const { parts, systems, robots, partDrawings, partFiles, partHistory, dismissedActions } = schema;

export type Twin = { systemId: string; systemName: string; label: string };

// The twin: another robot's system whose Final is the same document and tab on another branch.
// Robot B ↔ Robot A first, should a third robot share the document.
export async function findTwin(systemId: string): Promise<Twin | null> {
  const all = await cachedQuery(
    db
      .select({ id: systems.id, robotId: systems.robotId, name: systems.name, assemblyUrl: systems.assemblyUrl, robotName: robots.name, kind: robots.kind })
      .from(systems)
      .innerJoin(robots, eq(robots.id, systems.robotId))
      .where(robotNotOld),
    ["systems", "robots"],
  );
  const me = all.find((s) => s.id === systemId);
  if (!me?.assemblyUrl) return null;
  const twins = all.filter((s) => s.robotId !== me.robotId && isTwinLink(me.assemblyUrl, s.assemblyUrl));
  const t = twins.find((s) => branchRobotLabel(s.kind) && s.kind !== me.kind) ?? twins[0];
  return t ? { systemId: t.id, systemName: t.name, label: branchRobotLabel(t.kind) ?? t.robotName } : null;
}

// What matching and copying read of a part (no geometry or snapshots).
const columns = {
  id: parts.id,
  systemId: parts.systemId,
  isManual: parts.isManual,
  classification: parts.classification,
  sourceEid: parts.sourceEid,
  onshapePartId: parts.onshapePartId,
  onshapeName: parts.onshapeName,
  displayName: parts.displayName,
  shapeSig: parts.shapeSig,
  removedFromCadAt: parts.removedFromCadAt,
  spareOf: parts.spareOf,
  partNumber: parts.partNumber,
  description: parts.description,
  material: parts.material,
  inventoryItemId: parts.inventoryItemId,
  process1: parts.process1,
  addedProcesses: parts.addedProcesses,
  dxfFace: parts.dxfFace,
  boxQty: parts.boxQty,
  cotsLinks: parts.cotsLinks,
  unitPrice: parts.unitPrice,
  cotsCategory: parts.cotsCategory,
  designerName: parts.designerName,
  note: parts.note,
  drawingUrl: parts.drawingUrl,
  overriddenFields: parts.overriddenFields,
};
const selectRows = (systemIds: string[]) => db.select(columns).from(parts).where(inArray(parts.systemId, systemIds));
type Row = Awaited<ReturnType<typeof selectRows>>[number];
type FileRow = { id: string; partId: string; type: (typeof partFiles.$inferSelect)["type"]; r2Key: string; filename: string; contentType: string | null };

type Item = { partId: string; twinId: string; drawing: boolean; qa: boolean; files: FileRow[] };

// Per matched part, what there is to copy: setup fields, the drawing and its own QA lines (when the part
// has none) and uploaded files of a type the part has none of. A drawing PDF pulled from an Onshape drawing tab
// isn't copied: Robot A's own sync pulls its branch's.
function planCopy(systemId: string, rows: Row[], drawn: Set<string>, checked: Set<string>, files: FileRow[]) {
  const mine = rows.filter((r) => r.systemId === systemId);
  const theirs = rows.filter((r) => r.systemId !== systemId);
  const match = matchTwinParts(mine, theirs);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const canCopyFiles = storageConfigured();
  const items: Item[] = match.unchanged.flatMap(({ partId, twinId }) => {
    const has = new Set(files.filter((f) => f.partId === partId).map((f) => f.type));
    const item: Item = {
      partId,
      twinId,
      drawing: drawn.has(twinId) && !drawn.has(partId),
      qa: checked.has(twinId) && !checked.has(partId),
      files: canCopyFiles ? files.filter((f) => f.partId === twinId && !has.has(f.type) && !isOnshapeDrawingKey(f.r2Key)) : [],
    };
    const any = hasSetupToCopy(setupToCopy(byId.get(partId)!, byId.get(twinId)!)) || item.drawing || item.qa || item.files.length > 0;
    return any ? [item] : [];
  });
  return { match, items, mine, byId };
}

export type TwinOffer = {
  twin: string; // "Robot B's Intake"
  robot: string; // "Robot B"
  total: number; // this system's parts
  unchanged: number;
  copyable: number; // unchanged parts with something to copy
  changed: string[]; // names of the parts whose shape changed, listed, not copied
  // The card after the first sync; afterwards (Not now, or once the system's parts were edited)
  // only the "Copy setup from Robot B" button while there's something to copy.
  card: boolean;
};

// The offer for a member (null: no twin). It shows on every system page and panel view, so every
// read is cached (season readiness, 2026-12-16): both systems' part rows through `cachedRows` (a
// part edit re-reads only the rows that changed), the drawn part ids on `part_drawings` alone, and
// whether the system was edited on `parts` (every edit that writes part_history writes the part
// too). Uploaded files aren't probed here (`part_files` has no counter): the offer counts setup
// and drawings, and Copy setup still copies the files of the parts it copies.
const partXmin = sql<string>`"parts"."xmin"::text`;
export async function twinOffer(systemId: string, memberId: string): Promise<TwinOffer | null> {
  const twin = await findTwin(systemId);
  if (!twin) return null;
  const ids = [systemId, twin.systemId];
  const inIds = inArray(parts.systemId, ids);
  const [versioned, drawn, checked] = await Promise.all([
    cachedRows("parts", ["parts"], {
      all: db.select({ ...columns, xmin: partXmin }).from(parts).where(inIds).orderBy(parts.id),
      manifest: () => db.select({ id: parts.id, v: partXmin }).from(parts).where(inIds).orderBy(parts.id),
      some: (changed) => db.select({ ...columns, xmin: partXmin }).from(parts).where(and(inIds, inArray(parts.id, changed))),
      idOf: (r) => r.id,
      vOf: (r) => r.xmin,
    }),
    cachedQuery(db.select({ partId: partDrawings.partId }).from(partDrawings), ["part_drawings"]),
    partsWithQa(ids), // two small tables with no counter
  ]);
  const rows: Row[] = versioned; // the extra xmin is ignored
  const { match, items, mine, byId } = planCopy(systemId, rows, new Set(drawn.map((d) => d.partId)), checked, []);
  const offer: TwinOffer = {
    twin: `${twin.label}'s ${twin.systemName}`,
    robot: twin.label,
    total: mine.filter((p) => !p.removedFromCadAt && !p.spareOf).length,
    unchanged: match.unchanged.length,
    copyable: items.length,
    changed: match.changed.map(({ partId }) => {
      const p = byId.get(partId)!;
      return p.displayName ?? p.onshapeName ?? "A part";
    }),
    card: false,
  };
  if (!items.length) return offer;
  // Offered once, right after the first sync: until anyone edited the system's parts in the app
  // or a member said Not now (dismissed_actions keeps it per member, like a closed Recent action).
  const [edited] = await cachedQuery(
    db
      .select({ one: sql<number>`1` })
      .from(partHistory)
      .innerJoin(parts, eq(parts.id, partHistory.partId))
      .where(and(eq(parts.systemId, systemId), ne(partHistory.via, "sync")))
      .limit(1),
    ["parts"],
  );
  if (edited) return offer;
  const [dismissed] = await db
    .select({ one: sql`1` })
    .from(dismissedActions)
    .where(and(eq(dismissedActions.memberId, memberId), eq(dismissedActions.visitId, systemId)));
  offer.card = !dismissed;
  return offer;
}

// Not now: the card stays away for this member; the button stays.
export async function dismissTwinOffer(systemId: string, memberId: string) {
  await db.insert(dismissedActions).values({ memberId, visitId: systemId }).onConflictDoNothing();
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Copies the twin's setup onto this system's unchanged parts: one batch "Copied setup from Robot
// B" (each part's history carries a copiedSetup row naming the drawing and files it got), its own
// Recent action, one Undo. A member chose it, so nothing waits in To Review. Only what a part
// hasn't set is written, checked again on the locked rows.
export async function copyTwinSetup(systemId: string, memberId: string): Promise<{ error: string } | { batchId: string; copied: number; changed: number; twin: string }> {
  const twin = await findTwin(systemId);
  if (!twin) return { error: "This system has no twin on another branch." };
  const ids = [systemId, twin.systemId];
  const inSystems = db.select({ id: parts.id }).from(parts).where(inArray(parts.systemId, ids));
  const [rows, drawn, checked, files, [system]] = await Promise.all([
    selectRows(ids),
    db.select({ partId: partDrawings.partId }).from(partDrawings).where(inArray(partDrawings.partId, inSystems)),
    partsWithQa(ids),
    db
      .select({ id: partFiles.id, partId: partFiles.partId, type: partFiles.type, r2Key: partFiles.r2Key, filename: partFiles.filename, contentType: partFiles.contentType })
      .from(partFiles)
      .where(inArray(partFiles.partId, inSystems)),
    db.select({ robotId: systems.robotId }).from(systems).where(eq(systems.id, systemId)),
  ]);
  const { match, items, byId } = planCopy(systemId, rows, new Set(drawn.map((d) => d.partId)), checked, files);
  const name = `${twin.label}'s ${twin.systemName}`;
  if (!items.length || !system) return { batchId: randomUUID(), copied: 0, changed: match.changed.length, twin: name };

  // Files first, each under its own new key: deleting a part's file deletes its object, so two
  // parts never share one. Copies a lost race leaves unused are deleted at the end.
  const copies = new Map<string, FileRow[]>();
  await Promise.all(
    items.flatMap((i) =>
      i.files.map(async (f) => {
        const key = fileKey(`parts/${i.partId}/${f.type}`, f.filename);
        try {
          if (await copyObject(f.r2Key, key)) copies.set(i.partId, [...(copies.get(i.partId) ?? []), { ...f, id: randomUUID(), partId: i.partId, r2Key: key }]);
        } catch (err) {
          console.warn("Copy setup: a file didn't copy", err instanceof Error ? err.message : err);
        }
      }),
    ),
  );
  const drawings = items.some((i) => i.drawing)
    ? await db
        .select()
        .from(partDrawings)
        .where(
          inArray(
            partDrawings.partId,
            items.filter((i) => i.drawing).map((i) => i.twinId),
          ),
        )
    : [];
  const qaOf = await readQaLines(db, items.filter((i) => i.qa), memberId);
  const drawingOf = new Map(drawings.map((d) => [d.partId, d]));
  const targetOf = new Map(match.unchanged.map((p) => [p.twinId, p.partId]));
  const byPart = new Map(items.map((i) => [i.partId, i]));
  const stamp = new Date();
  const usedKeys = new Set<string>();
  const madeDrawings: { partId: string; twinId: string; edits: DrawingEdits }[] = [];

  const batchId = randomUUID();
  const { changed } = await db.transaction(async (tx) => {
    const result = await applyEachPartChanges(
      items.map((i) => ({ id: i.partId, changes: {} })),
      {
        memberId,
        via: "ui",
        batchId,
        tx,
        plan: (row) => {
          const item = byPart.get(row.id)!;
          const from = byId.get(item.twinId)!;
          const { changes, extra } = setupToCopy(row, from);
          const p = planPartUpdate(row, changes, "ui");
          for (const [field, value] of Object.entries(extra) as [keyof SetupExtra, unknown][]) {
            if (same(row[field], value)) continue;
            (p.set as Record<string, unknown>)[field] = value;
            p.history.push({ field, oldValue: row[field] ?? null, newValue: value });
          }
          const fileRows = copies.get(row.id) ?? [];
          const drawing = item.drawing && drawingOf.has(item.twinId);
          const lines = qaOf.get(row.id);
          if (!p.history.length && !drawing && !lines && !fileRows.length) return p;
          const copied: CopiedSetup = { from: from.id, robot: twin.label, ...(drawing && { drawingAt: stamp.toISOString() }), ...(lines && { qa: [...lines.items, ...lines.off].map((l) => l.id) }), ...(fileRows.length && { files: fileRows.map((f) => f.id) }) };
          p.history.push({ field: COPIED_SETUP, oldValue: null, newValue: copied });
          return p as Plan;
        },
        afterEach: async (tx, row, p) => {
          const copied = p.history.find((h) => h.field === COPIED_SETUP)?.newValue as CopiedSetup | undefined;
          if (!copied) return;
          const item = byPart.get(row.id)!;
          const d = drawingOf.get(item.twinId);
          if (copied.drawingAt && d) {
            // A fit note naming one of the twin's parts names its copy here.
            const edits: DrawingEdits = { ...d.edits, ...(d.edits.added && { added: d.edits.added.map((a) => (a.fitPartId && targetOf.has(a.fitPartId) ? { ...a, fitPartId: targetOf.get(a.fitPartId) } : a)) }) };
            const made = await tx.insert(partDrawings).values({ partId: row.id, rev: d.rev, part: d.part, edits, checksLeft: d.checksLeft, updatedBy: memberId, updatedAt: stamp }).onConflictDoNothing().returning({ partId: partDrawings.partId });
            if (made.length) madeDrawings.push({ partId: row.id, twinId: item.twinId, edits });
          }
          if (copied.qa) await writeQaLines(tx, new Map([[row.id, qaOf.get(row.id)!]]));
          const fileRows = copies.get(row.id) ?? [];
          if (fileRows.length) {
            // Locked part: an upload since the read keeps its type.
            const has = new Set((await tx.select({ type: partFiles.type }).from(partFiles).where(eq(partFiles.partId, row.id))).map((f) => f.type));
            const add = fileRows.filter((f) => !has.has(f.type));
            if (add.length) await tx.insert(partFiles).values(add.map((f) => ({ id: f.id, partId: f.partId, type: f.type, r2Key: f.r2Key, filename: f.filename, contentType: f.contentType, uploadedBy: memberId })));
            for (const f of add) usedKeys.add(f.r2Key);
          }
        },
      },
    );
    // Its own Recent action on the system, whichever page or the Onshape panel it was chosen on,
    // so its Revert takes back only the copy.
    await tx
      .update(partHistory)
      .set({ visitId: batchId, page: `/robots/${system.robotId}/systems/${systemId}` })
      .where(eq(partHistory.batchId, batchId));
    return result;
  });

  await deleteObjects([...copies.values()].flat().flatMap((f) => (usedKeys.has(f.r2Key) ? [] : [f.r2Key])));
  // The drawing's kept geometry and angled-view pictures, keyed by part in R2.
  if (storageConfigured()) {
    await Promise.all(
      madeDrawings.flatMap((m) =>
        [`drawings/${m.twinId}/body.json.gz`, ...(m.edits.extra ?? []).filter((x) => x.pic).map((x) => pictureKey(m.twinId, x.key))].map((from) =>
          copyObject(from, from.replace(`drawings/${m.twinId}/`, `drawings/${m.partId}/`)).catch((err) => console.warn("Copy setup: a drawing file didn't copy", err instanceof Error ? err.message : err)),
        ),
      ),
    );
  }
  return { batchId, copied: changed, changed: match.changed.length, twin: name };
}
