import "server-only";
import { cache as perRender } from "react";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { thumbKey } from "@/lib/onshape/thumbnails";
import { imageUrl } from "@/lib/storage/r2";
import { areaQueue, fabStage, machinesOf } from "@/lib/fab";
import { statusBreakdown } from "@/lib/stats";
import type { FolderRow, RobotFolder } from "@/config/robotFolders";
import { isPrototypes, isRobotKind, shownPhase, type RobotKind, type RobotPhase } from "@/config/robotKinds";
import type { PrototypeMain } from "@/db/schema";
import { listSystemSync, type SystemSync } from "@/lib/versions/sync";
import { countInventoryReviews } from "@/lib/review/inventory";
import { cachedQuery, cachedRows } from "./cache";
import { releasedQuantity } from "@/lib/parts/released";

const partXmin = sql<string>`"parts"."xmin"::text`;
const shellStatusColumns = {
  id: schema.parts.id,
  xmin: partXmin,
  systemId: schema.parts.systemId,
  classification: schema.parts.classification,
  quantity: schema.parts.quantity,
  releasedQuantity,
  designState: schema.parts.designState,
  process1: schema.parts.process1,
  doneProcess1: schema.parts.doneProcess1,
  addedProcesses: schema.parts.addedProcesses,
  qaHeld: schema.parts.qaHeld,
  cotsQa: schema.parts.cotsQa,
  inRobot: schema.parts.inRobot,
  spareOf: schema.parts.spareOf,
};

const { robots, systems, parts, partReviews } = schema;

// `main`: on a Prototypes entry, the main assembly the prototype is part of (null: stands alone).
export type ShellSystem = { id: string; name: string; assemblyUrl: string | null; studio: boolean; followVersions: boolean; main: string | null; percent: number; total: number; thumbUrl: string | null; sync: SystemSync };
export type ShellRobot = {
  id: string;
  name: string;
  year: number;
  code: string | null;
  mainAssemblyUrl: string | null;
  folder: RobotFolder | null;
  kind: RobotKind;
  phase: RobotPhase;
  // A Prototypes entry's main assemblies (Harel, 2026-12-20); empty on other kinds.
  mains: PrototypeMain[];
  percent: number;
  thumbUrl: string | null;
  systems: ShellSystem[];
  // Parts in process or released, in total and per machine (To Fab badges).
  fab: { total: number; byMachine: Record<string, number> };
  // Parts waiting at a Factory Fab factory, in total and per factory.
  factory: { total: number; byFactory: Record<string, number> };
  // Parts waiting at a team 3D printer, in total and per printer.
  print: { total: number; byPrinter: Record<string, number> };
  review: number; // parts waiting in To Review
};

// The Robots panel's folders in their order (Harel, 2026-12-17).
export const listRobotFolders = perRender(async (): Promise<FolderRow[]> =>
  cachedQuery(
    db.select({ key: schema.robotFolders.key, label: schema.robotFolders.label }).from(schema.robotFolders).orderBy(asc(schema.robotFolders.position), asc(schema.robotFolders.createdAt)),
    ["robot_folders"],
  ),
);

// The right sidebar: every robot with its systems, completion and a picture. A system's
// picture is its stored thumbnail or, until one exists, one of its part thumbnails, so this
// never calls Onshape. Once per server render: the layout and the page (home, CAD) share it.
export const listShellRobots = perRender(loadShellRobots);
async function loadShellRobots(): Promise<ShellRobot[]> {
  // One read of the systems for the panel and their sync state (a Drizzle query runs again each
  // time it is awaited, so it is turned into a promise once).
  const systemsRead = cachedQuery(db.select().from(systems).orderBy(asc(systems.name)), ["systems"]);
  const [robotRows, systemRows, statusRows, partThumbs, reviewRows, sync, inventoryReviews] = await Promise.all([
    cachedQuery(db.select().from(robots).orderBy(desc(robots.year), asc(robots.name)), ["robots"]),
    systemsRead,
    // Every live part's status columns; a part write re-reads only the parts it changed (cachedRows).
    cachedRows("parts", ["parts"], {
      all: db
        .select(shellStatusColumns)
        .from(parts)
        .where(isNull(parts.removedFromCadAt)),
      manifest: () => db.select({ id: parts.id, v: partXmin }).from(parts).where(isNull(parts.removedFromCadAt)),
      some: (ids) =>
        db
          .select(shellStatusColumns)
          .from(parts)
          .where(and(isNull(parts.removedFromCadAt), inArray(parts.id, ids))),
      idOf: (r) => r.id,
      vOf: (r) => r.xmin,
    }),
    cachedQuery(
      db
        .selectDistinctOn([parts.systemId], { systemId: parts.systemId, id: parts.id, rev: parts.thumbnailRev })
      .from(parts)
      .where(and(isNotNull(parts.thumbnailRev), isNull(parts.removedFromCadAt)))
      .orderBy(parts.systemId, desc(parts.quantity), asc(parts.id)),
      ["parts"],
    ),
    cachedQuery(
      db
        .select({ systemId: parts.systemId, n: count() })
        .from(partReviews)
        .innerJoin(parts, eq(parts.id, partReviews.partId))
        .where(isNull(parts.removedFromCadAt))
        .groupBy(parts.systemId),
      ["parts", "part_reviews"],
    ),
    systemsRead.then((rows) => listSystemSync(rows)),
    // Inventory changes waiting in To Review count on every active robot (one shared shelf).
    countInventoryReviews(),
  ]);
  const partThumb = new Map(partThumbs.map((t) => [t.systemId, thumbKey(t.id, t.rev!)]));
  const reviewsOf = new Map(reviewRows.map((r) => [r.systemId, r.n]));
  // Each system's part statuses, grouped in one pass (not one scan of every part per system).
  const statusOf = new Map<string, typeof statusRows>();
  for (const row of statusRows) {
    const list = statusOf.get(row.systemId!);
    if (list) list.push(row);
    else statusOf.set(row.systemId!, [row]);
  }

  const shellSystems = await Promise.all(
    systemRows.map(async (s) => {
      const key = s.thumbnailPath ?? partThumb.get(s.id);
      const b = statusBreakdown(statusOf.get(s.id) ?? []);
      return {
        robotId: s.robotId,
        id: s.id,
        name: s.name,
        assemblyUrl: s.assemblyUrl,
        studio: s.finalKind === "partstudio",
        followVersions: s.followVersions,
        main: s.prototypeMain,
        percent: b.percent,
        total: b.total,
        thumbUrl: key ? await imageUrl(key) : null,
        sync: sync.get(s.id) ?? { outdated: null, waiting: 0 },
      };
    }),
  );

  return Promise.all(
    robotRows.map(async (r) => {
      const own = shellSystems.filter((s) => s.robotId === r.id);
      const rows = own.flatMap((s) => statusOf.get(s.id) ?? []);
      const fab = { total: 0, byMachine: {} as Record<string, number> };
      for (const row of rows) {
        if (!fabStage(row)) continue;
        fab.total += 1;
        for (const m of machinesOf(row)) fab.byMachine[m] = (fab.byMachine[m] ?? 0) + 1;
      }
      const factory = { total: 0, byFactory: {} as Record<string, number> };
      const print = { total: 0, byPrinter: {} as Record<string, number> };
      for (const row of rows) {
        const f = areaQueue(row, "factory");
        if (f) {
          factory.total += 1;
          factory.byFactory[f] = (factory.byFactory[f] ?? 0) + 1;
        }
        const p = areaQueue(row, "print");
        if (p) {
          print.total += 1;
          print.byPrinter[p] = (print.byPrinter[p] ?? 0) + 1;
        }
      }
      return {
        fab,
        factory,
        print,
        review: own.reduce((n, s) => n + (reviewsOf.get(s.id) ?? 0), 0) + (r.folder === "old" ? 0 : inventoryReviews),
        id: r.id,
        name: r.name,
        year: r.year,
        code: r.code,
        mainAssemblyUrl: r.mainAssemblyUrl,
        folder: r.folder,
        kind: isRobotKind(r.kind) ? r.kind : "robot_a",
        phase: shownPhase(r),
        mains: isPrototypes(r.kind) ? r.prototypeMains : [],
        percent: statusBreakdown(rows).percent,
        thumbUrl: r.thumbnailPath ? await imageUrl(r.thumbnailPath) : (own.find((s) => s.thumbUrl)?.thumbUrl ?? null),
        systems: own.map((s) => ({ id: s.id, name: s.name, assemblyUrl: s.assemblyUrl, studio: s.studio, followVersions: s.followVersions, main: isPrototypes(r.kind) ? s.main : null, percent: s.percent, total: s.total, thumbUrl: s.thumbUrl, sync: s.sync })),
      };
    }),
  );
}

// An inventory category as the left panel's group folders list it.
export type ShellCategory = { id: string; label: string; group: string };
