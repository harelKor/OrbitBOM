import "server-only";
import { and, asc, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { COTS_IN_STOCK, COTS_RELEASED, ORDER_STATUSES, cotsStatusOf } from "@/config/cots";
import { db } from "@/db";
import { assemblyAsks, assemblySteps, assemblySubParts, assemblySubs, assemblyTicks, inventoryGroups, members, partHistory, parts, systems, type CotsLink, type StepCamera } from "@/db/schema";
import type { Ask } from "@/lib/assembly/asks";
import { short, type StepGuide, type Words } from "@/lib/assembly/guide";
import { published } from "@/lib/assembly/view";
import { stockOf, type PartStock, type ShelfOf } from "@/lib/assembly/stock";
import { firstName, type Worker } from "@/lib/assembly/working";
import { whoIsOn } from "@/lib/assembly/workingSave";
import { categoryOf, getCategory } from "@/lib/inventory/categories";
import { withCopies } from "@/lib/assembly/copies";
import { copyParts, sharedKeys } from "@/lib/assembly/copySizes";
import { screwSize } from "@/lib/assembly/fastenerSize";
import { siteOf } from "@/lib/cots";
import { partKey } from "@/lib/model/assembly";
import { robotModel } from "@/lib/model/build";
import { keptBoxes } from "@/lib/model/spread";
import { thumbKey } from "@/lib/onshape/thumbnails";
import { releasedQuantity } from "@/lib/parts/released";
import { imageUrl } from "@/lib/storage/r2";
import { cached, cachedQuery } from "./cache";
import { usageOf } from "./inventory";

// Everything the Assembly page shows (plan/assembly-guides.md): the robot's systems, its parts with
// the sub-assembly the team put each in, the sub-assemblies in the team's order, and the steps
// (the robot's own column too) with their ticks. Database only, no Onshape.
// `key`: the part's 3D model key, or `id:<part id>` for a part that isn't placed in the model
// (a COTS card added by hand): it still joins a step's parts list, just not its 3D.
// `stock`: how many copies are here and where the rest are (lib/assembly/ready.ts); only when asked
// for, and never on a spare copy, which no step builds with. `amounts`: its amount before each change made
// since the robot's first tick, oldest first (with `stock` only), for "2 more since it was built".
export type AssemblyPart = { key: string; id: string; systemId: string; name: string; number: string | null; qty: number; sub: string | null; cots: boolean; thumbUrl: string | null; stock?: PartStock; amounts?: { at: string; was: number }[] };
export type AssemblyStep = {
  id: string;
  systemId: string | null; // null: the robot's own column
  subCode: string | null;
  position: number;
  kind: "step" | "sub" | "system";
  subRef: string | null;
  systemRef: string | null; // kind "system": the system it stands for
  title: string;
  body: string;
  critical: boolean;
  partKeys: string[];
  stepRefs: string[]; // earlier steps of the same column brought in whole
  needs?: string[] | null; // the earlier steps of the column it waits for; null: every one before it
  job?: Words | null; // the job it is part of (lib/assembly/jobs.ts)
  camera: StepCamera | null;
  imageKey: string | null;
  imageUrl: string | null;
  guide?: StepGuide | null; // its pictures, with their links
  next?: StepGuide; // the same drawn again by Claude, waiting for CAD; only with `drafts`
  redrawn?: boolean; // `guide` is those new pictures (view.ts withNext): only CAD sees them so
  tick: { by: string | null; at: string } | null;
  working?: Worker; // who is building it now ("I'm on it"); only when asked for
  draft?: boolean; // Claude's, not approved yet: only CAD sees it
  updatedAt?: string; // so a save knows someone else saved it meanwhile
};
export type AssemblyData = {
  systems: { id: string; name: string }[];
  parts: AssemblyPart[];
  subs: AssemblySub[]; // per system, in the team's order
  // What each sub-assembly holds: parts and single copies ("<key>#<copy>", src/lib/assembly/copies.ts).
  // Left out (sandbox, tests): from the parts' `sub`.
  subItems?: { systemId: string; item: string; code: string }[];
  steps: AssemblyStep[];
  // Whose copy each single copy is, for parts that share one 3D key (every length of a standard screw):
  // "<key>#<copy>" → part id (src/lib/assembly/copySizes.ts).
  copyPart?: Record<string, string>;
  // What the parts' stock and amounts are now, in a word (with `stock` only): an open page compares it with
  // the server's (stockWord, components/assembly/useOthersTicks.ts).
  stockWord?: string;
  // What builders asked about the steps' pictures ("?"), by step; only when asked for, like `working`.
  asks?: Record<string, Ask[]>;
};
export type AssemblySub = { systemId: string; code: string; name: string };

// A part's key on the Assembly page (steps and sub-assemblies keep parts by it).
export const assemblyKey = (r: { id: string; did: string | null; eid: string | null; pid: string | null }) => (r.did && r.eid && r.pid ? partKey(r.did, r.eid, r.pid) : `id:${r.id}`);

// The keys of a system's parts that are in the BOM now.
export async function systemPartKeys(systemId: string, exec: Pick<typeof db, "select"> = db): Promise<Set<string>> {
  const rows = await exec
    .select({ id: parts.id, did: parts.sourceDid, eid: parts.sourceEid, pid: parts.onshapePartId })
    .from(parts)
    .where(and(eq(parts.systemId, systemId), isNull(parts.removedFromCadAt), isNull(parts.spareOf)));
  return new Set(rows.map(assemblyKey));
}

// What decides how many copies of each part are here (lib/assembly/stock.ts): the shelf as every page
// splits it between the robots, the item's order on its way, and the drawer. By part id. `word` changes when
// what can be built may have: a part arrived, passed its QA, moved on or changed its amount. Not with a tick,
// which only counts copies into the robot and sends its parts to assembly: the open pages get those as rows
// (lib/assembly/live.ts), and reading the page for each was dropped on purpose (Harel, 2026-12-31).
async function loadStock(systemIds: string[]): Promise<{ of: Map<string, PartStock>; word: string }> {
  const rows = await cachedQuery(
    db
      .select({
        id: parts.id,
        classification: parts.classification,
        quantity: parts.quantity,
        releasedQuantity,
        designState: parts.designState,
        process1: parts.process1,
        doneProcess1: parts.doneProcess1,
        addedProcesses: parts.addedProcesses,
        qaHeld: parts.qaHeld,
        cotsQa: parts.cotsQa,
        inRobot: parts.inRobot,
        stockCount: parts.stockCount,
        cotsDeliveryDate: parts.cotsDeliveryDate,
        assemblySentAt: parts.assemblySentAt,
        itemId: parts.inventoryItemId,
        link: firstLink,
        drawers: systems.drawers,
      })
      .from(parts)
      .innerJoin(systems, eq(systems.id, parts.systemId))
      .where(and(inArray(parts.systemId, [...systemIds].sort()), isNull(parts.removedFromCadAt), isNull(parts.spareOf)))
      .orderBy(asc(parts.id)),
    ["parts", "systems"],
  );
  // A made part's item is its material: only a bought part's is the part itself.
  const itemIds = [...new Set(rows.flatMap((r) => (r.classification === "cots" && r.itemId ? [r.itemId] : [])))].sort();
  const [{ items, cats, usage }, groups, orders] = await Promise.all([
    usageOf(itemIds),
    cachedQuery(db.select({ id: inventoryGroups.id, locationId: inventoryGroups.locationId }).from(inventoryGroups), ["inventory_groups"]),
    // Every card of these items, for the newest one on its way (a card Inventory sent to refill the shelf too).
    itemIds.length
      ? cachedQuery(
          db
            .select({ itemId: parts.inventoryItemId, designState: parts.designState, due: parts.cotsDeliveryDate, link: firstLink })
            .from(parts)
            .where(and(inArray(parts.inventoryItemId, itemIds), eq(parts.classification, "cots"), isNull(parts.removedFromCadAt)))
            .orderBy(desc(parts.createdAt)),
          ["parts"],
        )
      : [],
  ]);
  const orderOf = new Map<string, ShelfOf["order"]>();
  for (const o of orders) {
    const status = cotsStatusOf(o.designState);
    if (o.itemId && !orderOf.has(o.itemId) && status !== COTS_IN_STOCK && status !== COTS_RELEASED && ORDER_STATUSES.includes(status)) orderOf.set(o.itemId, { status, due: o.due, vendor: vendorOf(o.link) });
  }
  const itemById = new Map(items.map((i) => [i.id, i]));
  const groupPlace = new Map(groups.map((g) => [g.id, g.locationId]));
  const shelfOf = (r: (typeof rows)[number]): [ShelfOf | null, string | null] => {
    const item = r.classification === "cots" && r.itemId ? itemById.get(r.itemId) : undefined;
    if (!item) return [null, r.classification === "cots" ? null : (r.drawers["In Stock"] ?? null)];
    const cat = getCategory(cats, categoryOf(item, cats));
    // A sheet item's share isn't known, and an Old-folder robot has none: the card's own status counts.
    const used = cat?.sheet ? undefined : usage.get(item.id);
    const covered = used?.coveredOf.get(r.id);
    const place = item.locationId ?? (item.groupId ? groupPlace.get(item.groupId) : null) ?? null;
    return [covered === undefined ? null : { itemId: item.id, covered, order: orderOf.get(item.id) ?? null, ordered: used?.orderOf.get(r.id), refill: used?.coming.get(r.id) }, place];
  };
  const of = new Map<string, PartStock>();
  const said = rows.map((r) => {
    const [shelf, place] = shelfOf(r);
    const row = { ...r, vendor: vendorOf(r.link) };
    of.set(r.id, stockOf(row, shelf, place));
    const { have, inStock, where, due, coming } = stockOf({ ...row, inRobot: 0 }, shelf, place);
    return [r.id, r.quantity, have, inStock, where, due, coming, place];
  });
  return { of, word: short(JSON.stringify(said)) };
}

const firstLink = sql<CotsLink | null>`${parts.cotsLinks}->0`;
const vendorOf = (link: CotsLink | null) => (link?.url ? siteOf(link) : null);

// The same word for the ticks route, worked out once for every phone until a table it reads changes.
export function stockWord(robotId: string): Promise<string> {
  return cached(`assembly-stock:${robotId}`, ["parts", "systems", "robots", "inventory_items", "inventory_categories", "base_materials", "bores", "inventory_groups", "inventory_conditions", "batch_stock"], async () => {
    const ids = (await db.select({ id: systems.id }).from(systems).where(eq(systems.robotId, robotId))).map((s) => s.id);
    return ids.length ? (await loadStock(ids)).word : "";
  });
}

// The screws that share a 3D key, told apart by the size of their mesh.
async function loadCopyParts(robotId: string, list: AssemblyPart[]): Promise<Record<string, string> | null> {
  const shared = sharedKeys(list.filter((p) => screwSize(p.name)));
  if (!shared.size) return null;
  const model = await robotModel(robotId, undefined, "bom");
  if (!model) return null;
  const { placements } = withCopies(model);
  const keys = new Set([...shared.values()].map((rows) => rows[0].key));
  const used = [...new Set(placements.flatMap((p) => (keys.has(p.k) ? [p.s] : [])))];
  const boxes = new Map<number, Awaited<ReturnType<typeof keptBoxes>>>();
  for (let i = 0; i < used.length; i += 8) await Promise.all(used.slice(i, i + 8).map(async (s) => boxes.set(s, await keptBoxes(model.keys[s]))));
  return copyParts(shared, placements, model.groups, (s, key) => {
    const b = boxes.get(s)?.[key.slice(key.lastIndexOf(":") + 1)];
    return b ? [0, 1, 2].map((i) => (b[i + 3] - b[i]) * 1000) : null;
  });
}

// The parts whose amount changed since the first of these ticks. Nothing ticked: no read.
async function amountsSince(systemIds: string[], ticks: Date[]) {
  const out = new Map<string, { at: string; was: number }[]>();
  if (!ticks.length) return out;
  const rows = await db
    .select({ id: partHistory.partId, at: partHistory.at, was: partHistory.oldValue })
    .from(partHistory)
    .innerJoin(parts, eq(parts.id, partHistory.partId))
    .where(and(inArray(parts.systemId, systemIds), eq(partHistory.field, "quantity"), gt(partHistory.at, new Date(Math.min(...ticks.map(Number))))))
    .orderBy(asc(partHistory.at));
  for (const r of rows) if (typeof r.was === "number") out.set(r.id, [...(out.get(r.id) ?? []), { at: r.at.toISOString(), was: r.was }]);
  return out;
}

// The guide with a link to each of its stills (signed here, no network).
async function withLinks(g: StepGuide): Promise<StepGuide> {
  const link = async (key: string | null) => (key ? await imageUrl(key) : null);
  return {
    ...g,
    shots: await Promise.all(g.shots.map(async (x) => ({ ...x, imageUrl: await link(x.imageKey) }))),
    flip: g.flip && { ...g.flip, okUrl: await link(g.flip.okKey), badUrl: await link(g.flip.badKey) },
  };
}

// `drafts`: Claude's steps nobody approved yet too, only for who can write steps (`instruct`). Left out
// everywhere else, so no builder sees one and nothing counts one. `working`: with who is on which step.
export async function loadAssembly(robotId: string, { stock: withStock = false, drafts = false, working = false } = {}): Promise<AssemblyData> {
  const sysRows = await db.select({ id: systems.id, name: systems.name }).from(systems).where(eq(systems.robotId, robotId)).orderBy(asc(systems.name));
  const ids = sysRows.map((s) => s.id);
  if (!ids.length) return { systems: [], parts: [], subs: [], subItems: [], steps: [] };
  const [partRows, subRows, memberRows, stepRows, stock, on, askRows] = await Promise.all([
    db
      .select({
        id: parts.id,
        systemId: parts.systemId,
        did: parts.sourceDid,
        eid: parts.sourceEid,
        pid: parts.onshapePartId,
        displayName: parts.displayName,
        onshapeName: parts.onshapeName,
        partNumber: parts.partNumber,
        quantity: parts.quantity,
        classification: parts.classification,
        thumbnailRev: parts.thumbnailRev,
      })
      .from(parts)
      // A spare copy has its part's key: it showed as one more part of the step.
      .where(and(inArray(parts.systemId, ids), isNull(parts.removedFromCadAt), isNull(parts.spareOf)))
      // Always the same order: Postgres moves a row that was just written, and the 3D views started again.
      .orderBy(asc(parts.id)),
    db.select().from(assemblySubs).where(inArray(assemblySubs.systemId, ids)).orderBy(asc(assemblySubs.position), asc(assemblySubs.code)),
    db.select().from(assemblySubParts).where(inArray(assemblySubParts.systemId, ids)),
    db
      .select({ step: assemblySteps, tickAt: assemblyTicks.doneAt, tickBy: members.name })
      .from(assemblySteps)
      .leftJoin(assemblyTicks, eq(assemblyTicks.stepId, assemblySteps.id))
      .leftJoin(members, eq(members.id, assemblyTicks.memberId))
      .where(or(inArray(assemblySteps.systemId, ids), eq(assemblySteps.robotId, robotId)))
      .orderBy(asc(assemblySteps.position), asc(assemblySteps.createdAt)),
    withStock ? loadStock(ids) : null,
    working ? whoIsOn(robotId) : null,
    working
      ? db
          .select({ step: assemblyAsks.stepId, shot: assemblyAsks.shotId, kind: assemblyAsks.kind, member: assemblyAsks.memberId, name: members.name })
          .from(assemblyAsks)
          .innerJoin(assemblySteps, eq(assemblySteps.id, assemblyAsks.stepId))
          .leftJoin(members, eq(members.id, assemblyAsks.memberId))
          .where(and(isNull(assemblyAsks.closedAt), or(inArray(assemblySteps.systemId, ids), eq(assemblySteps.robotId, robotId))))
          .orderBy(asc(assemblyAsks.at))
      : null,
  ]);
  const asks: Record<string, Ask[]> = {};
  for (const a of askRows ?? []) (asks[a.step] ??= []).push({ shot: a.shot, kind: a.kind, member: a.member, by: a.name && firstName(a.name) });
  const amounts = withStock ? await amountsSince(ids, stepRows.flatMap((r) => r.tickAt ?? [])) : null;
  // A membership counts only while its sub-assembly is there.
  const codes = new Set(subRows.map((r) => `${r.systemId}|${r.code}`));
  const held = memberRows.filter((r) => codes.has(`${r.systemId}|${r.code}`));
  // `sub`: the sub-assembly holding the whole part (single copies are in subItems).
  const subOf = new Map(held.map((r) => [`${r.systemId}|${r.partKey}`, r.code]));
  // Thumbnail links are signed locally (no network), so every part gets one.
  const partsOut: AssemblyPart[] = (
    await Promise.all(
      partRows.map(async (r) => {
        if (!r.systemId) return null;
        const name = r.displayName ?? r.onshapeName ?? "Unnamed part";
        const key = assemblyKey(r);
        const thumbUrl = r.thumbnailRev ? await imageUrl(thumbKey(r.id, r.thumbnailRev)) : null;
        const st = stock?.of.get(r.id);
        return { key, id: r.id, systemId: r.systemId, name, number: r.partNumber, qty: r.quantity, sub: subOf.get(`${r.systemId}|${key}`) ?? null, cots: r.classification === "cots", thumbUrl, ...(st && { stock: st }), ...(amounts?.has(r.id) && { amounts: amounts.get(r.id) }) } satisfies AssemblyPart;
      }),
    )
  ).filter((p): p is AssemblyPart => !!p);
  const steps = await Promise.all(
    stepRows.map(async ({ step: s, tickAt, tickBy }) => ({
      id: s.id,
      systemId: s.systemId,
      subCode: s.subCode,
      position: s.position,
      kind: s.kind,
      subRef: s.subRef,
      systemRef: s.systemRef,
      title: s.title,
      body: s.body,
      critical: s.critical,
      partKeys: s.partKeys,
      stepRefs: s.stepRefs,
      needs: s.needs,
      job: s.job,
      camera: s.camera,
      imageKey: s.imageKey,
      imageUrl: s.imageKey ? await imageUrl(s.imageKey) : null,
      guide: s.guide && (await withLinks(s.guide)),
      ...(drafts && s.nextGuide && { next: await withLinks(s.nextGuide) }),
      tick: tickAt ? { by: tickBy, at: tickAt.toISOString() } : null,
      ...(on?.has(s.id) && { working: on.get(s.id) }),
      draft: s.draft,
      updatedAt: s.updatedAt.toISOString(),
    })),
  );
  const copyPart = stepRows.length ? await loadCopyParts(robotId, partsOut).catch(() => null) : null;
  const all: AssemblyData = {
    ...(copyPart && { copyPart }),
    ...(stock && { stockWord: stock.word }),
    ...(askRows && { asks }),
    systems: sysRows,
    parts: partsOut,
    subs: subRows.map((r) => ({ systemId: r.systemId, code: r.code, name: r.name })),
    subItems: held.map((r) => ({ systemId: r.systemId, item: r.partKey, code: r.code })),
    steps,
  };
  return drafts ? all : published(all);
}
