import "server-only";
import { listRawStock } from "@/lib/data/materials";
import { collidingNumbers, cotsTypeProblem, numberOf } from "@/lib/parts/dataChecks";
import { and, asc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { COTS_IN_STOCK, ORDER_STATUSES } from "@/config/cots";
import { db, schema } from "@/db";
import { inIds } from "@/db/ids";
import type { Shelf, ShelfSuggestion } from "@/components/bom/types";
import { categoryImageUrl, listCategories } from "@/lib/data/categories";
import { groupsOfParts } from "@/lib/data/groups";
import { shelfOfParts } from "@/lib/data/inventory";
import { cotsCategoryOf } from "@/lib/cots";
import { categoryOf, type InvCategory } from "@/lib/inventory/categories";
import { partKey } from "@/lib/model/assembly";
import { thumbKey } from "@/lib/onshape/thumbnails";
import { partOnshapeUrl, type PartAt } from "@/lib/onshape/partLink";
import { parseOnshapeUrl } from "@/lib/onshape/url";
import { bomModelRef } from "@/lib/model/build";
import { isOnshapeDrawingKey } from "@/lib/parts/files";
import { computeStatus, orderStatus } from "@/lib/status";
import { versionLabel } from "@/lib/versions/label";
import { fabChanged } from "@/lib/versions/release";
import { shapeChanged } from "@/lib/versions/shapeChanged";
import { imageUrl } from "@/lib/storage/r2";
import { cachedQuery, cachedRows, type Watched } from "./cache";
import { mergesOfParts } from "@/lib/merges/of";
import { robotNotOld } from "@/lib/robotFolders";
import { boughtParts, inOrders } from "@/lib/parts/onOrder";
import { raisedOf } from "@/lib/parts/orderRest";
import { releasedQuantity } from "@/lib/parts/released";
import { changeFlag, isReleased } from "@/lib/drawing/lock";
import { outdatedDrawing } from "@/lib/drawing/outdated";

const { parts, partVersions, systems, systemVersions, robots, members, partFiles, merges, mergeMembers, partDrawings, inventoryItems, partReviews } = schema;

// `onshape`: a drawing pulled from an Onshape drawing tab (Sync Onshape drawings).
export type PartFileRef = { id: string; type: string; filename: string; onshape?: boolean };

// Loaded through the part's system, so systemId is always set; only a COTS card added on the COTS
// page has none (systemId "" there).
// Columns only the server uses (sync, versions, history read them from the database): left out of
// every BOM page, which sends each part to the browser; a robot's page holds hundreds.
const SERVER_ONLY = ["boxQty", "classGuess", "dxfFace", "shapeSig", "sourceWid", "sourceWvm", "releasedRowId", "releasedVersionId", "versionName", "versionRowId", "extraProcesses", "thumbHash", "updatedBy"] as const;
type ServerOnly = (typeof SERVER_ONLY)[number];
function forBom(p: typeof parts.$inferSelect): Omit<typeof parts.$inferSelect, ServerOnly> {
  const out: Record<string, unknown> = { ...p };
  for (const k of SERVER_ONLY) delete out[k];
  return out as Omit<typeof parts.$inferSelect, ServerOnly>;
}

export type BomPart = Omit<typeof parts.$inferSelect, "systemId" | ServerOnly> & {
  systemId: string;
  status: string;
  systemName: string;
  robotName: string | null; // the part window's System line shows "Robot › System" (Harel, 2026-12-17)
  lastModifiedByName: string | null;
  files: PartFileRef[];
  thumbUrl: string | null;
  modelKey: string | null; // the part's key in the robot's 3D model
  onshape: string | null; // the part in Onshape at its system's BOM version (null: not known)
  groups: { id: string; name: string; color: string | null }[];
  hasDrawing: boolean;
  drawingChecksLeft: number | null; // its checklist's open lines; null = not checked yet
  drawingOutdated: boolean; // the part changed in Onshape since its drawing was made
  drawingChanged: boolean; // its drawing changed after release and the shop hasn't seen it (lib/drawing/lock.ts)
  shelf: Shelf | null;
  shelfSuggestion: ShelfSuggestion | null;
  review: boolean; // a suggestion waits in To Review: the card shows ✓ / ✕
  rounded: boolean; // its material was rounded to the nearest stock item: the card shows ≈
  pendingName: string | null; // a new name waits in To Review (Robot A's letter bump, naming/bump.ts)
  // The state the part was released to fab at (plan/fab-version-lock.md); To Fab shows it.
  fabLock: FabLock | null;
  // The BOM version the part is at ("V70"), on the part window's Last edited line (Harel, 2026-12-19).
  versionLabel: string | null;
  // Data checks that only warn (lib/parts/dataChecks.ts, audit 2026-11-20).
  typeWarning: string | null; // a COTS-typed part that is really made
  nameCollision: boolean; // its part number is on a different shape in the same system too
};

export type FabLock = {
  label: string | null; // "V70"
  name: string | null; // the version's name
  partName: string | null;
  quantity: number;
  material: string | null;
  thumbUrl: string | null;
  studio: string | null;
  bomLabel: string | null; // the BOM's version when it moved past the locked one: "Fab: V4 (BOM: V5)"
  changed: boolean; // the BOM's latest state differs in shape or quantity
  shape: boolean; // in shape: pieces already made are of the old one (versions/oldPieces.ts)
  // A committed version changed the part after it was released (in shape, amount or anything
  // else): the red Changed warning on its card, window and Shop Fab, with Update (Harel, 2026-12-22).
  outdated: boolean;
  at: string;
};

const partXmin = sql<string>`"parts"."xmin"::text`;
// Everything a BOM row shows, as a short hash: the part's, its drawing's and its To Review entry's
// row versions, and the two names. A drawing saved anywhere used to reload every part list whole
// (17% of a heavy day's traffic, 2026-12-23).
const partVersion = sql<string>`left(md5(row("parts"."xmin", ${systems.name}, ${members.name}, "part_drawings"."xmin", "part_reviews"."xmin")::text), 12)`;
const partColumns = { part: parts, xmin: partVersion, systemName: systems.name, lastModifiedByName: members.name, drawingOf: partDrawings.partId, drawingRev: partDrawings.rev, drawingLock: partDrawings.lock, drawingChecks: partDrawings.checksLeft, reviewOf: partReviews.partId, reviewRounded: sql<boolean>`coalesce(${partReviews.reason} like '%Rounded to nearest:%', false)`, reviewName: sql<string | null>`${partReviews.pending}->>'displayName'` };

async function load(where: ReturnType<typeof and>, { anySystem = false } = {}): Promise<BomPart[]> {
  const order = [asc(parts.partNumber), asc(parts.displayName), asc(parts.onshapeName)];
  const full = (filter: ReturnType<typeof and>) => {
    const base = db.select(partColumns).from(parts);
    return (anySystem ? base.leftJoin(systems, eq(systems.id, parts.systemId)) : base.innerJoin(systems, eq(systems.id, parts.systemId)))
      .leftJoin(members, eq(members.id, parts.lastModifiedBy))
      .leftJoin(partDrawings, eq(partDrawings.partId, parts.id))
      .leftJoin(partReviews, eq(partReviews.partId, parts.id))
      .where(filter)
      .orderBy(...order);
  };
  // Kept in memory until one of these tables changes (cache.ts); a write re-reads
  // only the rows it changed (cachedRows): a BOM page is opened far more often than its parts change.
  const tables: Watched[] = ["parts", "systems", "members", "part_drawings", "part_reviews"];
  const rows = await cachedRows(tables, tables, {
    all: full(where),
    manifest: () => {
      const base = db.select({ id: parts.id, v: partVersion }).from(parts);
      return (anySystem ? base.leftJoin(systems, eq(systems.id, parts.systemId)) : base.innerJoin(systems, eq(systems.id, parts.systemId)))
        .leftJoin(members, eq(members.id, parts.lastModifiedBy))
        .leftJoin(partDrawings, eq(partDrawings.partId, parts.id))
        .leftJoin(partReviews, eq(partReviews.partId, parts.id))
        .where(where)
        .orderBy(...order);
    },
    some: (ids) => full(and(where, inArray(parts.id, ids))),
    idOf: (r) => r.part.id,
    vOf: (r) => r.xmin,
  });
  // Files, thumbnail links, groups and the shelf don't depend on each other: one round trip.
  const ids = rows.map((r) => r.part.id);
  // A spare copy (Robot A) shows its part's pictures and files: they're kept under the part's id.
  const own = (p: typeof parts.$inferSelect) => p.spareOf ?? p.id;
  const fileIds = [...new Set([...ids, ...rows.flatMap((r) => (r.part.spareOf ? [r.part.spareOf] : []))])];
  const [files, thumbs, lockedThumbs, labels, groups, shelf, bomAt, rawStock, robotOf] = await Promise.all([
    ids.length
      ? db
          .select({ id: partFiles.id, partId: partFiles.partId, type: partFiles.type, filename: partFiles.filename, r2Key: partFiles.r2Key })
          .from(partFiles)
          .where(inIds(partFiles.partId, fileIds))
      : [],
    Promise.all(
      rows
        .filter((r) => r.part.thumbnailRev)
        .map(async (r) => [r.part.id, await imageUrl(thumbKey(own(r.part), r.part.thumbnailRev!))] as const),
    ).then((entries) => new Map(entries)),
    // Pictures kept for a released state that the BOM has moved past.
    Promise.all(
      rows
        .filter((r) => r.part.releasedSnapshot?.thumbnailRev && r.part.releasedSnapshot.thumbnailRev !== r.part.thumbnailRev)
        .map(async (r) => [r.part.id, await imageUrl(thumbKey(own(r.part), r.part.releasedSnapshot!.thumbnailRev!))] as const),
    ).then((entries) => new Map(entries)),
    bomLabels(rows.map((r) => r.part.versionRowId).filter((id): id is string => !!id)),
    groupsOfParts(ids),
    shelfOfParts(rows.map((r) => r.part)),
    bomStates(rows.map((r) => r.part.systemId)),
    rows.some((r) => r.part.classification === "cots") ? listRawStock() : [],
    // Every system's robot name: a small table, kept in memory until systems or robots change.
    cachedQuery(db.select({ id: systems.id, name: robots.name }).from(systems).innerJoin(robots, eq(robots.id, systems.robotId)), ["systems", "robots"]).then((r) => new Map(r.map((x) => [x.id, x.name]))),
  ]);
  const raw = { ids: new Map(rawStock.map((i) => [i.id, i.name])), names: new Set(rawStock.map((i) => i.name)) };
  // Part numbers on two shapes, per system (what Update BOM's check compares).
  const sysNumber = (p: typeof parts.$inferSelect) => (p.isManual || p.removedFromCadAt || !numberOf(p) ? null : `${p.systemId}|${numberOf(p)}`);
  // Bought parts are bought by name: a belt modelled at two lengths isn't a collision.
  const shapeOf = (p: typeof parts.$inferSelect) => (p.classification === "cots" ? null : p.shapeSig);
  let colliding = collidingNumbers(rows.map((r) => r.part), sysNumber, shapeOf);
  if (colliding.size) {
    // Parts merged into one row are one part: no collision between them (Harel, 2026-12-28).
    const mergeOf = await mergesOfParts(rows.filter((r) => colliding.has(sysNumber(r.part) ?? "")).map((r) => r.part.id));
    if (mergeOf.size) colliding = collidingNumbers(rows.map((r) => r.part), sysNumber, (p) => shapeOf(p) && (mergeOf.get(p.id) ?? shapeOf(p)));
  }
  const filesOf = new Map<string, PartFileRef[]>();
  for (const { partId, r2Key, ...f } of files) {
    filesOf.set(partId, [...(filesOf.get(partId) ?? []), isOnshapeDrawingKey(r2Key) ? { ...f, onshape: true } : f]);
  }
  return rows.map((r) => ({
    ...forBom(r.part),
    systemId: r.part.systemId ?? "",
    groups: groups.get(r.part.id) ?? [],
    thumbUrl: thumbs.get(r.part.id) ?? null,
    modelKey:
      r.part.sourceDid && r.part.sourceEid && r.part.onshapePartId ? partKey(r.part.sourceDid, r.part.sourceEid, r.part.onshapePartId) : null,
    onshape: onshapeOfPart(r.part, bomAt),
    status: computeStatus(r.part),
    systemName: r.systemName ?? "",
    robotName: (r.part.systemId && robotOf.get(r.part.systemId)) || null,
    lastModifiedByName: r.lastModifiedByName,
    hasDrawing: r.drawingOf !== null,
    drawingChecksLeft: r.drawingChecks,
    drawingOutdated: r.drawingOf !== null && outdatedDrawing(r.drawingRev, r.part), // against the shape the shop makes
    drawingChanged: r.drawingOf !== null && changeFlag(isReleased(r.part), r.drawingLock),
    review: r.reviewOf !== null,
    rounded: r.reviewOf !== null && !!r.reviewRounded,
    pendingName: r.reviewName ?? null,
    files: filesOf.get(own(r.part)) ?? [],
    shelf: shelf.shelf.get(r.part.id) ?? null,
    shelfSuggestion: shelf.suggestion.get(r.part.id) ?? null,
    // The BOM's label only when it moved past the released state, as before.
    fabLock: fabLockOf(r.part, lockedThumbs.get(r.part.id) ?? thumbs.get(r.part.id) ?? null, r.part.versionRowId !== r.part.releasedRowId ? (labels.get(r.part.versionRowId ?? "") ?? null) : null),
    versionLabel: labels.get(r.part.versionRowId ?? "") ?? null,
    typeWarning: cotsTypeProblem(r.part, raw),
    nameCollision: colliding.has(sysNumber(r.part) ?? ""),
  }));
}

function fabLockOf(p: typeof parts.$inferSelect, thumbUrl: string | null, bomLabel: string | null): FabLock | null {
  const s = p.releasedSnapshot;
  if (!s) return null;
  const bom = bomLabel !== s.versionLabel ? bomLabel : null;
  const changed = fabChanged(p);
  return { label: s.versionLabel, name: s.versionName, partName: s.name, quantity: s.quantity, material: s.material, thumbUrl, studio: s.studio, bomLabel: bom, changed, shape: shapeChanged(s.shapeSig, p.shapeSig), outdated: changed || !!bom, at: s.at };
}

// Where each system's BOM version was read (its assembly document's version or microversion, and
// the other documents' versions it keeps), for the part window's Onshape button. No Onshape call.
async function bomStates(systemIds: (string | null)[]): Promise<Map<string, PartAt>> {
  const ids = [...new Set(systemIds.filter((x): x is string => !!x))];
  if (!ids.length) return new Map();
  const rows = await cachedQuery(
    db
      .select({ id: systems.id, url: systems.assemblyUrl, ref: systemVersions.onshapeRef })
      .from(systems)
      .innerJoin(systemVersions, eq(systemVersions.id, systems.currentVersionId))
      .where(inArray(systems.id, ids.sort())),
    ["systems", "system_versions"],
  );
  const out = new Map<string, PartAt>();
  for (const r of rows) {
    const asm = r.url ? parseOnshapeUrl(r.url) : null;
    if (!asm || !r.ref) continue;
    out.set(r.id, { asm: { base: asm.baseUrl, did: asm.did, eid: asm.eid ?? null }, at: bomModelRef(r.ref, asm.did), docs: r.ref.sources });
  }
  return out;
}

// The part's Part Studio at its system's BOM version: that document's version when the BOM version
// keeps it, the assembly's state when the Part Studio is in the assembly's document, else the
// version Onshape's BOM said the assembly inserts it at. Null when none is known.
function onshapeOfPart(p: Pick<typeof parts.$inferSelect, "systemId" | "sourceDid" | "sourceEid" | "sourceWvm" | "sourceWid">, states: Map<string, PartAt>): string | null {
  const state = p.systemId ? states.get(p.systemId) : undefined;
  if (!state) return null;
  const src = p.sourceDid && p.sourceEid ? { did: p.sourceDid, eid: p.sourceEid } : null;
  // A linked document Onshape's BOM read by version (the long name taken too, to be safe).
  const inserted = src && src.did !== state.asm.did && !state.docs?.[src.did] && p.sourceWvm?.toLowerCase().startsWith("v") && p.sourceWid ? { [src.did]: { versionId: p.sourceWid } } : {};
  return partOnshapeUrl(src, { ...state, docs: { ...state.docs, ...inserted } });
}

// The version labels ("V70") of these part version rows. Each version's Onshape reference is read
// once, not once per part (it's the big column: Supabase egress), and both reads are kept until a
// version changes: a part version row never moves to another version without one (deleteVersion).
async function bomLabels(rowIds: string[]): Promise<Map<string, string>> {
  if (!rowIds.length) return new Map();
  const rows = await cachedQuery(db.select({ id: partVersions.id, versionId: partVersions.versionId }).from(partVersions).where(inArray(partVersions.id, [...new Set(rowIds)].sort())), ["system_versions"]);
  const versionIds = [...new Set(rows.map((r) => r.versionId))];
  if (!versionIds.length) return new Map();
  const versions = await cachedQuery(db.select({ id: systemVersions.id, seq: systemVersions.seq, onshapeRef: systemVersions.onshapeRef }).from(systemVersions).where(inArray(systemVersions.id, versionIds.sort())), ["system_versions"]);
  const label = new Map(versions.map((v) => [v.id, versionLabel(v)]));
  return new Map(rows.flatMap((r) => (label.has(r.versionId) ? [[r.id, label.get(r.versionId)!] as const] : [])));
}

export function listSystemParts(systemId: string) {
  return load(and(eq(parts.systemId, systemId), isNull(parts.removedFromCadAt)));
}

// The system's parts dismissed in the Name collision window: in CAD but not used.
export function listDismissedParts(systemId: string) {
  return load(and(eq(parts.systemId, systemId), isNotNull(parts.dismissedAt)));
}

// The made parts of its system that wear this part's number, dismissed ones too: the Name
// collision window's cards.
export async function listCollision(partId: string): Promise<BomPart[]> {
  const [part] = await db.select({ systemId: parts.systemId, partNumber: parts.partNumber, onshapeName: parts.onshapeName }).from(parts).where(eq(parts.id, partId));
  const number = part && numberOf(part);
  if (!part?.systemId || !number) return [];
  const all = (await Promise.all([listSystemParts(part.systemId), listDismissedParts(part.systemId)])).flat();
  return all.filter((p) => !p.isManual && p.classification !== "cots" && numberOf(p) === number);
}

// One part, for its details window opened away from its BOM page (an inventory item's Needed by),
// with the robot it's on (for Locate). Null when it was deleted.
export async function getPart(partId: string): Promise<{ part: BomPart; robotId: string | null } | null> {
  const [part] = await load(eq(parts.id, partId), { anySystem: true });
  if (!part) return null;
  const [sys] = part.systemId ? await db.select({ robotId: systems.robotId }).from(systems).where(eq(systems.id, part.systemId)) : [];
  return { part, robotId: sys?.robotId ?? null };
}

export function listRobotParts(robotId: string) {
  return load(and(eq(systems.robotId, robotId), isNull(parts.removedFromCadAt)));
}

// My Parts: live parts on active robots where the member is the designer or a fabricator.
// People are stored by name on the card, as in FRCBOM. The system column shows "Robot › System".
export async function listMyParts(memberName: string) {
  const systemRows = await db
    .select({ id: systems.id, name: systems.name, robotName: robots.name })
    .from(systems)
    .innerJoin(robots, eq(robots.id, systems.robotId))
    .where(robotNotOld);
  if (!systemRows.length) return [];
  const label = new Map(systemRows.map((s) => [s.id, `${s.robotName} › ${s.name}`]));
  const rows = await load(
    and(
      inArray(
        parts.systemId,
        systemRows.map((s) => s.id),
      ),
      isNull(parts.removedFromCadAt),
      or(
        eq(parts.designerName, memberName),
        sql`exists (select 1 from jsonb_each_text(${parts.fabricators}) f where f.value = ${memberName})`,
      ),
    ),
  );
  return rows.map((p) => ({ ...p, systemName: label.get(p.systemId) ?? p.systemName }));
}

// Who can make a batch: the Build Team first, then everyone else, each by name (audit, 2026-11-20).
// Every member's name, the Build team first; `build` = theirs, for the batch picker's highlight.
export async function listMemberNames(): Promise<{ names: string[]; build: string[] }> {
  const rows = await db
    .select({ name: members.name, team: members.team })
    .from(members)
    .orderBy(sql`${members.team} is distinct from 'build'`, asc(members.name));
  return { names: rows.map((r) => r.name), build: rows.filter((r) => r.team === "build").map((r) => r.name) };
}

// A system's merged listings, with their members in a stable order.
export async function listSystemMerges(systemId: string) {
  const rows = await db
    .select({ id: merges.id, name: merges.name, partId: mergeMembers.partId })
    .from(merges)
    .innerJoin(mergeMembers, eq(mergeMembers.mergeId, merges.id))
    .innerJoin(parts, eq(parts.id, mergeMembers.partId))
    .where(eq(merges.systemId, systemId))
    .orderBy(asc(parts.onshapeName), asc(parts.id));
  const out = new Map<string, { id: string; name: string; partIds: string[] }>();
  for (const r of rows) {
    const m = out.get(r.id) ?? { id: r.id, name: r.name, partIds: [] };
    m.partIds.push(r.partId);
    out.set(r.id, m);
  }
  return [...out.values()];
}

// `raised`: how much CAD raised its quantity since its order's amount was set (lib/parts/raised.ts).
export type CotsPart = BomPart & { robotId: string | null; robotName: string | null; category: string; raised?: number };
const ON_ORDER = ORDER_STATUSES.filter((s) => s !== COTS_IN_STOCK) as string[];

type CotsNamed = { id: string; displayName: string | null; onshapeName: string | null; material: string | null; cotsCategory: string | null; inventoryItemId: string | null };

// Each COTS part's filter box (an inventory category; a linked item's own category wins), and
// the categories, with their pictures' links.
export async function cotsCategories(list: CotsNamed[]): Promise<{ categories: InvCategory[]; of: Map<string, string> }> {
  const itemIds = [...new Set(list.flatMap((p) => (p.inventoryItemId ? [p.inventoryItemId] : [])))];
  const [categories, items] = await Promise.all([
    listCategories(),
    itemIds.length ? db.select({ id: inventoryItems.id, name: inventoryItems.name, category: inventoryItems.category }).from(inventoryItems).where(inArray(inventoryItems.id, itemIds)) : [],
  ]);
  const ids = categories.map((c) => c.id);
  const itemCat = new Map(items.map((i) => [i.id, categoryOf(i, categories)]));
  await Promise.all(categories.map(async (c) => (c.imageUrl = await categoryImageUrl(c.image))));
  return { categories, of: new Map(list.map((p) => [p.id, cotsCategoryOf(p, ids, p.inventoryItemId ? itemCat.get(p.inventoryItemId) : null)])) };
}

// The COTS page: COTS parts on active robots, in CAD or still on order (lib/parts/onOrder.ts), each with its robot (null for a card in the
// General section, added on the COTS page for no robot); robots newest first.
export async function listCotsParts(): Promise<{ robots: { id: string; name: string }[]; parts: CotsPart[]; categories: InvCategory[] }> {
  const [robotRows, systemRows] = await Promise.all([
    db.select({ id: robots.id, name: robots.name }).from(robots).where(robotNotOld).orderBy(sql`${robots.year} desc`, asc(robots.name)),
    db.select({ id: systems.id, robotId: systems.robotId }).from(systems).innerJoin(robots, eq(robots.id, systems.robotId)).where(robotNotOld),
  ]);
  const robotOfSystem = new Map(systemRows.map((s) => [s.id, s.robotId]));
  const nameOf = new Map(robotRows.map((r) => [r.id, r.name]));
  const own = [
    isNull(parts.systemId),
    ...(systemRows.length ? [inArray(parts.systemId, systemRows.map((s) => s.id))] : []),
  ];
  const rows = await load(and(or(...own), inOrders(), boughtParts()), { anySystem: true });
  const raised = await raisedOf(db, rows.filter((p) => !p.removedFromCadAt && !p.restock && p.classification === "cots" && ON_ORDER.includes(orderStatus(p))));
  const { categories, of } = await cotsCategories(rows);
  // An item with no picture of its own shows its category's, as on Inventory (Harel, 2026-11-24).
  const catImage = new Map(categories.map((c) => [c.id, c.imageUrl ?? null]));
  const withCategoryPicture = (p: (typeof rows)[number], category: string) => {
    const url = p.shelf && !p.shelf.thumbUrl ? catImage.get(category) : null;
    return url ? { shelf: { ...p.shelf!, thumbUrl: url, categoryThumb: true } } : {};
  };
  return {
    robots: robotRows,
    categories,
    parts: rows.flatMap((p) => {
      const robotId = p.systemId ? robotOfSystem.get(p.systemId)! : p.robotId;
      // A system-less card of an Old-folder robot stays with that robot.
      if (robotId && !nameOf.has(robotId)) return [];
      const category = of.get(p.id)!;
      return [{ ...p, ...(raised.has(p.id) && { raised: raised.get(p.id) }), ...withCategoryPicture(p, category), robotId, robotName: robotId ? nameOf.get(robotId)! : null, category }];
    }),
  };
}

// How many COTS parts of active robots are in each status, for the COTS home page.
export async function countCotsStatuses(): Promise<Map<string, number>> {
  const rows = await db
    .select({ classification: parts.classification, designState: parts.designState, quantity: parts.quantity, releasedQuantity, process1: parts.process1, doneProcess1: parts.doneProcess1, addedProcesses: parts.addedProcesses, qaHeld: parts.qaHeld, cotsQa: parts.cotsQa })
    .from(parts)
    .leftJoin(systems, eq(systems.id, parts.systemId))
    .leftJoin(robots, eq(robots.id, sql`coalesce(${systems.robotId}, ${parts.robotId})`))
    // General cards (no system, no robot) count too.
    .where(and(or(isNull(robots.id), robotNotOld), inOrders(), boughtParts()));
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(orderStatus(r), (counts.get(orderStatus(r)) ?? 0) + 1);
  return counts;
}

// The robot's BOM parts by their key in its 3D model, for a 3D view that has no cards to read
// them from (a part window's Locate in robot): a click there names the part and opens it.
// `onshape`: the part in Onshape at its system's BOM version, for the 3D menu's "Open in Onshape"
// (a plain link, no API call).
export type ModelPart = { key: string; id: string; systemId: string; name: string; onshape?: string };
export async function modelPartsOfRobot(robotId: string): Promise<ModelPart[]> {
  const cols = {
    id: parts.id,
    xmin: partXmin,
    systemId: parts.systemId,
    sourceDid: parts.sourceDid,
    sourceEid: parts.sourceEid,
    pid: parts.onshapePartId,
    sourceWvm: parts.sourceWvm,
    sourceWid: parts.sourceWid,
    displayName: parts.displayName,
    onshapeName: parts.onshapeName,
  };
  const of = eq(systems.robotId, robotId);
  const rows = await cachedRows(["parts", "systems"], ["parts", "systems"], {
    all: db.select(cols).from(parts).innerJoin(systems, eq(systems.id, parts.systemId)).where(of).orderBy(parts.id),
    manifest: () => db.select({ id: parts.id, v: partXmin }).from(parts).innerJoin(systems, eq(systems.id, parts.systemId)).where(of).orderBy(parts.id),
    some: (ids) => db.select(cols).from(parts).innerJoin(systems, eq(systems.id, parts.systemId)).where(and(of, inArray(parts.id, ids))),
    idOf: (r) => r.id,
    vOf: (r) => r.xmin,
  });
  const states = await bomStates(rows.map((r) => r.systemId));
  return rows.flatMap((r) => {
    if (!r.sourceDid || !r.sourceEid || !r.pid || !r.systemId) return [];
    const onshape = onshapeOfPart(r, states);
    return [
      {
        key: partKey(r.sourceDid, r.sourceEid, r.pid),
        id: r.id,
        systemId: r.systemId,
        name: r.displayName ?? r.onshapeName ?? "Unnamed part",
        ...(onshape && { onshape }),
      },
    ];
  });
}
