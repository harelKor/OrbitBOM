import "server-only";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gzip as gzipCb } from "node:zlib";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { reportError } from "@/lib/health/appErrors";
import { afterResponse } from "@/lib/later";
import type { GeometrySketch, ModelKind, VersionRef } from "@/db/schema";
import { modelSig } from "@/lib/check/sig";
import { isNoAnswer, logCalls, onshapeClient, OnshapeError, type OnshapeClient } from "@/lib/onshape/client";
import { partsList } from "@/lib/onshape/partsList";
import { keepPeek, takePeek } from "@/lib/onshape/peek";
import { processState } from "@/lib/processState";
import { fetchSketches } from "@/lib/onshape/sketches";
import { contextKey, studioRevisions, studioState, type StudioContext } from "@/lib/onshape/studioRevs";
import { apiPath, onshapeUrl, parseOnshapeUrl, type OnshapeRef } from "@/lib/onshape/url";
import { imageUrl, objectExists, putObject, StorageNotConfiguredError, storageConfigured } from "@/lib/storage/r2";
import { flattenAssembly, partKey, sharedNames, type AssemblyDefinition, type StudioRef } from "./assembly";
import { applyLimits, readMates, type GroupMates, type Joint, type LimitAsk, type ReadMates, type Relation } from "./mates";
import { saveSnapshot } from "./snapshotStore";
import { applyShifts, prototypeShifts } from "./spread";
import { encodeMeshes, lookOf, meshesFromTessellation, type Appearance, type Mesh, type Tessellation } from "./mesh";

const { robots, systems, systemVersions, onshapeCache } = schema;

// Off the main thread: a big Part Studio's file takes long enough to hold up everyone's requests.
const gzip = promisify(gzipCb);

// The robot's 3D model, built from its systems' assemblies in Onshape. One build step runs
// per request until `deadline` and the browser calls again until it's done:
//   1. change check: each workspace assembly document's microversion (1 call each; stops if
//      unchanged). A system pinned by Update CAD (a version or microversion) needs none;
//   2. the assembly definitions of the groups that moved: every part and where it sits (1 call
//      per system), and each Part Studio's own revision (1 call per document context, kept for
//      versions and microversions); the other groups keep their plan;
//   3. one tessellation per Part Studio revision not already in R2 (1 call each). A Part
//      Studio's file is keyed by its own revision, so an edit or a new version re-exports only
//      what changed, and review rounds (src/lib/reviews/) share the same files.
//      When some bodies come without a colour, 1 more call reads the Part Studio's parts list
//      for their appearances.
// What's built is kept in onshape_cache under "robot-model:<robotId>"; nothing here runs
// while a page renders.

export const TESS_VERSION = "3"; // bump to re-export every mesh after changing the parameters below or the file format
export const TESS_QUERY = "angleTolerance=0.35&chordTolerance=0.0005&outputFacetNormals=false&outputVertexNormals=false&outputFaceAppearances=true";
// One part read by itself for a cut file: 0.01 mm. The model's 0.5 mm is for looking at.
const CUT_QUERY = "angleTolerance=0.1&chordTolerance=0.00001&outputFacetNormals=false&outputVertexNormals=false";

// One copy of a part in its assembly: a short hash of its Onshape occurrence path (the instance
// ids down the tree), which stays the same from version to version. The Assembly page keeps single
// copies in steps by it (Harel, 2026-12-21).
export const occurrenceId = (path: readonly string[]) => createHash("sha1").update(path.join("/")).digest("base64url").slice(0, 10);
export type ModelPlacement = { s: number; k: string; t: number[]; g?: number; b?: number; o?: string }; // studio index, part key, transform, group, rigid body (mates.ts), occurrence id (occurrenceId)
// A joint of the model (mates.ts) with its bodies numbered across the whole model and its group.
export type ModelJoint = Joint & { g: number };
// A group is one linked assembly: the systems that use it (usually one), for showing and
// hiding subsystems in the viewer. Models built before groups existed have none.
export type ModelGroup = { systemIds: string[]; name: string };
// `state`: the Part Studio's revision name (studioRevs.ts), so its parts list is shared with the BOM.
// `sketches`: a Geometry sketches job instead (sketch.ts): those sketches of the Part Studio at
// `path`, kept in R2 as JSON under `key`.
export type Job = { key: string; path: string; state?: string; configuration?: string; linkDid?: string; sketches?: GeometrySketch[]; done?: boolean };
// A Geometry sketches file placed in the model: its job / studio index, its transform, group, and
// the robot or system it belongs to (its sketches' keys, sketch.ts).
export type SketchPlacement = { s: number; t: number[]; g?: number; owner: string };
export type Built = { rev: string; builtAt: string; studios: string[]; placements: ModelPlacement[]; groups?: ModelGroup[]; sketches?: SketchPlacement[]; joints?: ModelJoint[]; relations?: Relation[]; fixed?: number[] };
export type Draft = { rev: string; jobs: Job[]; placements: ModelPlacement[]; groups?: ModelGroup[]; names?: Record<string, string>; sketches?: SketchPlacement[]; joints?: ModelJoint[]; relations?: Relation[]; fixed?: number[] };
const SKETCH_VERSION = "1"; // bump to fetch every sketch file again after changing its format
const PLAN_VERSION = "g5"; // g3: mates, g4: fixed parts, g5: mates to an assembly origin (2026-11-18) // bump when the plan's shape changes, so the next Update replans
// One group's plan (a linked assembly or Part Studio), kept so a rebuild reads only the groups
// that moved. `sketch`: its Geometry sketches' file (job j) and where they sit. `oneName`: parts used in
// two sizes under one name (sharedNames).
export type GroupPlan = { rev: string; jobs: Job[]; placements: { j: number; k: string; t: number[]; o?: string }[]; names: Record<string, string>; sketch?: { j: number; t: number[]; owner: string }; mates?: GroupMates; oneName?: string[] };
type State = { built?: Built; draft?: Draft; plans?: Record<string, GroupPlan> };

// The robot's 3D models: the Final (the CAD page, at each system's CAD state: Update CAD moves it),
// the Basepart, and the BOM model (Harel, 2026-11-18): each system at its current BOM version, for
// the BOM pages, part pictures and part windows, so Update CAD never shows on the BOM before the BOM
// is updated. Built with the Final (buildModel), sharing its plans and Part Studio files when a
// system's BOM and CAD are on the same state, so it costs nothing extra then.
export type BuildKind = ModelKind | "bom";

// The Final model keeps the key it always had; the Basepart model is new (Harel, 2026-11-12).
const cacheKey = (robotId: string, kind: BuildKind = "final") => (kind === "final" ? `robot-model:${robotId}` : `robot-model:${robotId}:${kind}`);

export async function loadState(robotId: string, kind: BuildKind = "final"): Promise<State> {
  const [row] = await db.select({ payload: onshapeCache.payload }).from(onshapeCache).where(eq(onshapeCache.key, cacheKey(robotId, kind)));
  return (row?.payload as State) ?? {};
}

// A robot's model state is loaded whole and saved whole, so whatever changes it takes its turn: a slow
// build used to put back the other systems as they were when it began. (One server process, so a queue
// in memory is enough, as long as it is the process's one: the viewer's API route and Update CAD's
// server action run different copies of this file, so the queue lives in processState.) Nothing run in
// a turn may ask for another turn of the same robot: it would wait for itself. `busy` counts those
// running and waiting.
const turns = processState("model:turns", () => new Map<string, { last: Promise<unknown>; busy: number }>());
function inTurn<T>(robotId: string, run: () => Promise<T>): Promise<T> {
  const turn = turns.get(robotId) ?? { last: Promise.resolve(), busy: 0 };
  turns.set(robotId, turn);
  turn.busy++;
  const mine = turn.last.then(run).finally(() => {
    if (!--turn.busy) turns.delete(robotId);
  });
  turn.last = mine.catch(() => {});
  return mine;
}
const othersWait = (robotId: string) => (turns.get(robotId)?.busy ?? 0) > 1;

// Only the built model, for the viewer and the part windows: the draft and the group plans can
// be far bigger and only the build steps need them (every 3D view sent the whole payload before,
// 2026-11-14).
// Kept in the server's memory until its row is saved again (audit 2026-11-25 PERF-1/2: every
// viewer mount, part window and pictures request read the whole placement list from Supabase).
// Each use reads only the row's save time; every write goes through saveState, which sets it.
// Callers must not change what they get: it's the kept copy. One for the process (processState), so a
// model isn't held twice by the pages' and the API routes' copies of this file.
type BuiltPart = "all" | "sketches";
const builtMemo = processState("model:built", () => new Map<string, { stamp: string; built: Built }>());
const BUILT_MEMO_MAX = 12;

async function builtStamps(keys: string[]): Promise<Map<string, string>> {
  const rows = await db
    .select({ key: onshapeCache.key, stamp: sql<string>`${onshapeCache.fetchedAt}::text || coalesce(${onshapeCache.microversion}, '')` })
    .from(onshapeCache)
    .where(inArray(onshapeCache.key, keys));
  return new Map(rows.map((r) => [r.key, r.stamp]));
}

async function readBuilt(key: string, part: BuiltPart): Promise<Built | undefined> {
  const built =
    part === "all"
      ? sql<Built | null>`${onshapeCache.payload} -> 'built'`
      : sql<Built | null>`case when ${onshapeCache.payload} ? 'built' then jsonb_build_object('studios', ${onshapeCache.payload} -> 'built' -> 'studios', 'sketches', ${onshapeCache.payload} -> 'built' -> 'sketches') end`;
  const [row] = await db.select({ built }).from(onshapeCache).where(eq(onshapeCache.key, key));
  return row?.built ?? undefined;
}

// The built states of several rows (one stamp read), from memory when they haven't been saved since.
async function memoBuilt(wanted: { key: string; part: BuiltPart }[]): Promise<(Built | undefined)[]> {
  const stamps = await builtStamps([...new Set(wanted.map((w) => w.key))]);
  return Promise.all(
    wanted.map(async ({ key, part }) => {
      const id = `${key}#${part}`;
      const stamp = stamps.get(key);
      if (!stamp) {
        builtMemo.delete(id);
        return undefined;
      }
      const hit = builtMemo.get(id);
      if (hit?.stamp === stamp) {
        builtMemo.delete(id);
        builtMemo.set(id, hit);
        return hit.built;
      }
      const built = await readBuilt(key, part);
      if (built) {
        builtMemo.set(id, { stamp, built });
        while (builtMemo.size > BUILT_MEMO_MAX) builtMemo.delete(builtMemo.keys().next().value!);
      } else builtMemo.delete(id);
      return built;
    }),
  );
}

async function loadBuilt(robotId: string, kind: BuildKind = "final"): Promise<Built | undefined> {
  return (await memoBuilt([{ key: cacheKey(robotId, kind), part: "all" }]))[0];
}

// A model's built state and the Basepart's sketches (its studios and sketch placements, not its
// parts), since the Final and BOM models show them too. The BOM model used to read the Final's
// whole model only to keep its Basepart half (PERF-1).
async function loadWithSketches(robotId: string, kind: "final" | "bom"): Promise<{ built?: Built; basepart?: Pick<Built, "studios" | "sketches"> }> {
  const [built, basepart] = await memoBuilt([
    { key: cacheKey(robotId, kind), part: "all" },
    { key: cacheKey(robotId, "basepart"), part: "sketches" },
  ]);
  return { built, basepart };
}

// The Final model's signature as the CAD page works it out from what `robotModel` sends (lib/check/sig.ts):
// tells the server whether the newest Design check ran on this model. Once per built model.
const sigs = new WeakMap<Built, string>();
export async function builtSig(robotId: string): Promise<string | null> {
  const built = await loadBuilt(robotId);
  if (!built) return null;
  let sig = sigs.get(built);
  if (!sig) {
    const sketches = new Set((built.sketches ?? []).map((s) => built.studios[s.s]));
    sig = modelSig({ studios: [], keys: built.studios.map((k) => (sketches.has(k) ? "" : k)), placements: built.placements });
    sigs.set(built, sig);
  }
  return sig;
}

async function saveState(robotId: string, state: State, kind: BuildKind = "final") {
  const values = { payload: state, microversion: state.built?.rev ?? null, fetchedAt: new Date() };
  await db
    .insert(onshapeCache)
    .values({ key: cacheKey(robotId, kind), ...values })
    .onConflictDoUpdate({ target: onshapeCache.key, set: values });
}

export async function deleteRobotModel(robotId: string) {
  await inTurn(robotId, () => db.delete(onshapeCache).where(inArray(onshapeCache.key, [cacheKey(robotId, "final"), cacheKey(robotId, "basepart"), cacheKey(robotId, "bom")])));
}

// After an unsync (Onshape panel): a model with nothing left to draw is dropped, so the unsynced
// parts don't stay on screen (a build with no sources can't run). True when something is left.
export function dropModelIfEmpty(robotId: string, kind: ModelKind): Promise<boolean> {
  return inTurn(robotId, async () => {
    if ((await modelSources(robotId, kind)).length) return true;
    const keys = kind === "basepart" ? [cacheKey(robotId, "basepart")] : [cacheKey(robotId, "final"), cacheKey(robotId, "bom")];
    await db.delete(onshapeCache).where(inArray(onshapeCache.key, keys));
    return false;
  });
}

// When the robot's model was last built, for the dashboard. A database read only.
export async function robotModelBuiltAt(robotId: string, kind: BuildKind = "final"): Promise<string | null> {
  const [row] = await db
    .select({ builtAt: sql<string | null>`${onshapeCache.payload} -> 'built' ->> 'builtAt'` })
    .from(onshapeCache)
    .where(eq(onshapeCache.key, cacheKey(robotId, kind)));
  return row?.builtAt ?? null;
}

// Both models' build times, for pages with the Basepart | Final toggle (one read).
export async function robotModelsBuiltAt(robotId: string): Promise<Record<ModelKind, string | null>> {
  const rows = await db
    .select({ key: onshapeCache.key, builtAt: sql<string | null>`${onshapeCache.payload} -> 'built' ->> 'builtAt'` })
    .from(onshapeCache)
    .where(inArray(onshapeCache.key, [cacheKey(robotId, "final"), cacheKey(robotId, "basepart")]));
  const at = (kind: ModelKind) => rows.find((r) => r.key === cacheKey(robotId, kind))?.builtAt ?? null;
  return { final: at("final"), basepart: at("basepart") };
}

// Which of a robot's models really hold parts: an empty assembly builds a model with none.
export async function modelsWithParts(robotId: string): Promise<Record<ModelKind, boolean>> {
  const [final, basepart] = await memoBuilt([
    { key: cacheKey(robotId, "final"), part: "all" },
    { key: cacheKey(robotId, "basepart"), part: "all" },
  ]);
  return { final: !!final?.placements.length, basepart: !!basepart?.placements.length };
}

// The built model with short-lived links to its mesh files, for the viewer. With `systemId` (a
// system page, which only ever draws its own subsystem) just the placements of the groups that
// system is in, and only the Part Studio files they use: a phone downloads and decodes a few
// meshes instead of the whole robot. A model built before groups existed is sent whole.
// `keys` are the files' R2 keys, next to their links: a key names one Part Studio revision, so
// the browser keeps each file under it and downloads only the ones it hasn't seen
// (src/components/viewer/meshCache.ts).
// `sketches`: the Geometry sketch files (sketch.ts) and where they sit. The Final model shows the
// Basepart's sketches too, hidden until Shift+H (`sketchesHidden`; Harel, 2026-11-12).
export type ModelSketches = { url: string | null; key: string; t: number[]; g?: number; owner: string };
// `shifts`: on a Prototypes entry's whole view, how far each group was moved (metres, by group;
// spread.ts), so a page can keep comment points in Onshape's own frame.
export type RobotModel = { builtAt: string; studios: (string | null)[]; keys: string[]; placements: ModelPlacement[]; groups: ModelGroup[]; sketches: ModelSketches[]; sketchesHidden?: boolean; joints?: ModelJoint[]; relations?: Relation[]; fixed?: number[]; shifts?: ([number, number, number] | null)[] };
// `bom`: the BOM model, or the Final while the BOM model isn't built yet; it shows the Basepart's
// sketches like the Final. `spread`: the whole model of a Prototypes entry with its standalone
// prototypes beside the main assemblies (Harel, 2026-12-20; spread.ts); a system's own view and other
// kinds are never moved. `leaveOut`: systems not drawn (retired prototypes, on the dashboard).
export async function robotModel(robotId: string, systemId?: string, kind: BuildKind = "final", spread = false, leaveOut: ReadonlySet<string> = new Set()): Promise<RobotModel | null> {
  const { built, basepart } = kind === "basepart" ? { built: await loadBuilt(robotId, kind), basepart: undefined } : await loadWithSketches(robotId, kind);
  if (kind === "bom" && !built) return robotModel(robotId, systemId, "final", spread, leaveOut);
  if (!built || !storageConfigured()) return null;
  const groups = built.groups ?? [];
  const isOut = (g: number | undefined) => leaveOut.size > 0 && g !== undefined && !!groups[g]?.systemIds.length && groups[g].systemIds.every((id) => leaveOut.has(id));
  const own = (g: number | undefined) => !isOut(g) && (!systemId || !groups.length || (g !== undefined && !!groups[g]?.systemIds.includes(systemId)));
  const sketchKeys = new Set((built.sketches ?? []).map((s) => built.studios[s.s]));
  // Sketch files aren't meshes: the viewer gets them apart, and no studio link for them.
  let studios = built.studios.map((k) => (sketchKeys.has(k) ? null : k));
  let { placements } = built;
  if ((systemId || leaveOut.size) && groups.length) {
    const kept = placements.filter((p) => own(p.g));
    const used = [...new Set(kept.map((p) => p.s))];
    const index = new Map(used.map((s, i) => [s, i]));
    studios = used.map((s) => built.studios[s]);
    placements = kept.map((p) => ({ ...p, s: index.get(p.s)! }));
  }
  let sketches: Omit<ModelSketches, "url">[] = (built.sketches ?? []).filter((s) => own(s.g)).map((s) => ({ key: built.studios[s.s], t: s.t, g: s.g, owner: s.owner }));
  if (kind !== "basepart") sketches = basepartSketchesFor(basepart, robotId, groups, systemId).filter((s) => !isOut(s.g));
  // The joints of the groups sent, and the relations between them (renumbered).
  const jointIndex = new Map<number, number>();
  const joints = (built.joints ?? []).filter((j, i) => own(j.g) && jointIndex.set(i, jointIndex.size));
  const relations = (built.relations ?? []).flatMap((r) => (jointIndex.has(r.from) && jointIndex.has(r.to) ? [{ ...r, from: jointIndex.get(r.from)!, to: jointIndex.get(r.to)! }] : []));
  let shifts: ([number, number, number] | null)[] | null = null;
  let movedJoints = joints;
  if (spread && !systemId) {
    shifts = await prototypeShifts(robotId, cacheKey(robotId, kind), built, isOut).catch((err) => {
      console.warn("Prototypes layout skipped", err instanceof Error ? err.message : err);
      return null;
    });
    if (shifts) {
      const moved = applyShifts(shifts, { placements, sketches, joints });
      placements = moved.placements;
      sketches = moved.sketches;
      movedJoints = moved.joints ?? joints;
    }
  }
  return {
    builtAt: built.builtAt,
    studios: await Promise.all(studios.map((key) => (key ? imageUrl(key) : null))),
    keys: studios.map((k) => k ?? ""),
    placements,
    groups,
    ...(shifts ? { shifts } : {}),
    sketches: await Promise.all(sketches.map(async (s) => ({ ...s, url: await imageUrl(s.key) }))),
    ...(kind !== "basepart" ? { sketchesHidden: true } : {}),
    ...(movedJoints.length ? { joints: movedJoints } : {}),
    ...(relations.length ? { relations } : {}),
    ...(movedJoints.length && built.fixed?.length ? { fixed: built.fixed } : {}),
  };
}

// The Basepart model's sketches, moved onto the Final model's groups: a system's sketches go with
// the Final group that system is in (a system without a Final has nowhere to show them); the
// robot's own stay ungrouped.
function basepartSketchesFor(built: Pick<Built, "studios" | "sketches"> | undefined, robotId: string, groups: ModelGroup[], systemId?: string): Omit<ModelSketches, "url">[] {
  if (!built?.sketches?.length) return [];
  return built.sketches.flatMap((s) => {
    const key = built.studios[s.s];
    if (s.owner === robotId) return systemId ? [] : [{ key, t: s.t, owner: s.owner }];
    if (systemId && s.owner !== systemId) return [];
    const g = groups.findIndex((gr) => gr.systemIds.includes(s.owner));
    return g >= 0 ? [{ key, t: s.t, g, owner: s.owner }] : [];
  });
}

// Every part key in the BOM model (else the Final) with the R2 file of the Part Studio that holds it.
export async function builtStudios(robotId: string): Promise<Map<string, string>> {
  const built = (await loadBuilt(robotId, "bom")) ?? (await loadBuilt(robotId));
  return new Map(built?.placements.map((p) => [p.k, built.studios[p.s]]) ?? []);
}

// The BOM model's files with, for each system, whether they are of its current BOM version: the model
// is rebuilt after a BOM update, later or (3D views left off, a failed build) not at all. Read from
// the database only.
export async function builtAtBom(robotId: string): Promise<{ files: Map<string, string>; current: (systemId: string | null) => boolean } | null> {
  const [built, sources] = await Promise.all([loadBuilt(robotId, "bom").then((b) => b ?? loadBuilt(robotId)), modelSources(robotId, "bom")]);
  if (!built) return null;
  return {
    files: new Map(built.placements.map((p) => [p.k, built.studios[p.s]])),
    current: (systemId) => {
      const ref = sources.find((s) => systemId && s.group.systemIds.includes(systemId)) ?? sources.find((s) => !s.group.systemIds.length);
      return !!ref && built.rev.includes(`|${ref.wvm}:${ref.wvmid}:${ref.eid}:`); // as groupRev names it
    },
  };
}

// The R2 file of the Part Studio that holds this part in the BOM model (else the Final), if any:
// a part window shows the part as the BOM has it.
export async function builtStudioFor(robotId: string, key: string): Promise<string | null> {
  const built = (await loadBuilt(robotId, "bom")) ?? (await loadBuilt(robotId));
  const placement = built?.placements.find((p) => p.k === key);
  return placement ? built!.studios[placement.s] : null;
}

// A Part Studio's meshes (1 call). Bodies the tessellation sent without a colour take the part's
// appearance from the Part Studio's parts list, which the BOM's part data reads too and keeps
// under the Part Studio's revision (partsList.ts): usually no call at all. That read is best
// effort: without them those parts are drawn plain, but when Onshape gave no answer (a limit, an outage)
// it throws, as the file is kept for good. `shapeOnly`: one part for a cut file, finer and with no colours.
// `extra` is the query's tail: "&configuration=...", "&partId=...". `state`: the Part Studio's
// revision name (studioRevs.ts), when known.
export async function studioMeshes(client: OnshapeClient, path: string, extra = "", state: string | null = null, shapeOnly = false): Promise<Mesh[]> {
  const tess = await client.json<Tessellation>(`partstudios/${path}/tessellatedfaces?${shapeOnly ? CUT_QUERY : TESS_QUERY}${extra}`);
  let meshes = meshesFromTessellation(tess);
  if (!shapeOnly && meshes.some((m) => !m.appearance)) {
    const looks = await partAppearances(client, path, extra.replace(/&partId=[^&]*/g, ""), state);
    if (looks.size) meshes = meshesFromTessellation(tess, looks);
  }
  return meshes;
}

async function partAppearances(client: OnshapeClient, path: string, extra: string, state: string | null): Promise<Map<string, Appearance>> {
  try {
    const parts = await partsList(client, path, state, extra);
    return new Map(
      parts.flatMap((p) => {
        const look = p.partId ? lookOf(p.appearance) : undefined;
        return look ? [[p.partId, look] as const] : [];
      }),
    );
  } catch (err) {
    // No answer now isn't "no colours": the file is kept for good, and its parts stayed grey.
    if (isNoAnswer(err)) throw err;
    return new Map();
  }
}

export type BuildStep =
  | { state: "done"; unchanged: boolean; parts: number; calls: number }
  | { state: "working"; done: number; total: number; calls: number };

// What a group is read from: an assembly (its definition), a Part Studio (its parts, where they
// were drawn: a Basepart before its assembly exists), or only Geometry sketches (the robot's own,
// when its Basepart isn't one of the model's sources). `sketch`: the Part Studio its chosen
// sketches come from, and whose they are (a system's id, or the robot's).
export type ModelSource = OnshapeRef & {
  group: ModelGroup;
  kind: "assembly" | "partstudio" | "sketches";
  sketch?: { studio: OnshapeRef; chosen: GeometrySketch[]; owner: string };
};

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

// The sketches part of a source, when some were chosen.
function sketchOf(studioUrl: string | null, chosen: GeometrySketch[], owner: string): ModelSource["sketch"] {
  const studio = studioUrl ? parseOnshapeUrl(studioUrl) : null;
  return studio?.eid && chosen.length ? { studio, chosen, owner } : undefined;
}

// The model's sources. Final: every system's (Final) assembly, as FRCBOM's Onshape panel links
// them (subsystems are drawn where their own assembly puts them), or a prototype's Part Studio; a robot without linked systems
// falls back to its main (Final) assembly. Basepart (Harel, 2026-11-12): every system's Basepart,
// Part Studio or assembly, read on its workspace; the robot's own Basepart when no system has one,
// else just its Geometry sketches.
export async function modelSources(robotId: string, kind: BuildKind = "final"): Promise<ModelSource[]> {
  if (kind === "basepart") return basepartSources(robotId);
  const rows = await db
    .select({ id: systems.id, name: systems.name, url: systems.assemblyUrl, finalKind: systems.finalKind, follow: systems.followVersions, seen: systems.followedVersionId, pinned: systems.modelRef, ref: systemVersions.onshapeRef })
    .from(systems)
    .leftJoin(systemVersions, eq(systemVersions.id, systems.currentVersionId))
    .where(eq(systems.robotId, robotId))
    .orderBy(asc(systems.createdAt));
  const sources: ModelSource[] = [];
  for (const r of rows) {
    const linked = r.url ? parseOnshapeUrl(r.url) : null;
    if (!linked?.eid) continue;
    // Read where the last Update CAD (or Update BOM with its 3D views) left it: a version or a
    // microversion. Before any, a system that follows Onshape versions is drawn at the version
    // it's on, not the students' workspace; before its first commit, at the newest version seen.
    const vid = r.follow ? (r.ref?.vid ?? r.seen) : null;
    // The BOM model: where the current BOM version was read, when that's the assembly's document.
    // The Final too while it's on that version; Update CAD's own state is only moved by Update CAD.
    const own = bomModelRef(r.ref, linked.did);
    const at = kind === "bom" && own ? own : (r.pinned ?? (vid ? { wvm: "v" as const, wvmid: vid } : null));
    // Rebuild 3D model: the same parts, read where they were moved to since.
    const later = own && r.ref?.did === linked.did && at?.wvm === own.wvm && at.wvmid === own.wvmid ? r.ref.model : undefined;
    const ref = at ? { ...linked, wvm: (later ?? at).wvm, wvmid: (later ?? at).wvmid } : linked;
    const same = sources.find((o) => onshapeUrl(o) === onshapeUrl(ref));
    if (same) {
      same.group.systemIds.push(r.id);
      same.group.name += `, ${r.name}`;
    } else sources.push({ ...ref, kind: r.finalKind === "partstudio" ? "partstudio" : "assembly", group: { systemIds: [r.id], name: r.name } });
  }
  if (sources.length) return sources;
  const [robot] = await db.select({ name: robots.name, url: robots.mainAssemblyUrl }).from(robots).where(eq(robots.id, robotId));
  const main = robot?.url ? parseOnshapeUrl(robot.url) : null;
  return main?.eid ? [{ ...main, kind: "assembly", group: { systemIds: [], name: robot.name } }] : [];
}

async function basepartSources(robotId: string): Promise<ModelSource[]> {
  const [rows, [robot]] = await Promise.all([
    db
      .select({ id: systems.id, name: systems.name, url: systems.basepartUrl, kind: systems.basepartKind, studio: systems.basepartStudioUrl, sketches: systems.basepartSketches, pinned: systems.basepartModelRef })
      .from(systems)
      .where(eq(systems.robotId, robotId))
      .orderBy(asc(systems.createdAt)),
    db.select({ name: robots.name, url: robots.basepartUrl, kind: robots.basepartKind, studio: robots.basepartStudioUrl, sketches: robots.basepartSketches, pinned: robots.basepartModelRef }).from(robots).where(eq(robots.id, robotId)),
  ]);
  const sources: ModelSource[] = [];
  for (const r of rows) {
    const linked = r.url ? parseOnshapeUrl(r.url) : null;
    if (!linked?.eid) continue;
    // Where the last Basepart update was committed (Harel, 2026-11-13), else its workspace.
    const ref = r.pinned ? { ...linked, wvm: r.pinned.wvm, wvmid: r.pinned.wvmid } : linked;
    const same = sources.find((o) => onshapeUrl(o) === onshapeUrl(ref));
    if (same) {
      same.group.systemIds.push(r.id);
      same.group.name += `, ${r.name}`;
    } else sources.push({ ...ref, kind: r.kind === "partstudio" ? "partstudio" : "assembly", group: { systemIds: [r.id], name: r.name }, sketch: sketchOf(r.studio, r.sketches, r.id) });
  }
  if (!robot) return sources;
  const ownLink = robot.url ? parseOnshapeUrl(robot.url) : null;
  const own = ownLink && robot.pinned ? { ...ownLink, wvm: robot.pinned.wvm, wvmid: robot.pinned.wvmid } : ownLink;
  const sketch = sketchOf(robot.studio, robot.sketches, robotId);
  if (!sources.length && own?.eid) return [{ ...own, kind: robot.kind === "partstudio" ? "partstudio" : "assembly", group: { systemIds: [], name: robot.name }, sketch }];
  if (sketch) sources.push({ ...sketch.studio, kind: "sketches", group: { systemIds: [], name: `${robot.name} geometry` }, sketch });
  return sources;
}

// One group's revision: where its assembly is read, and the workspace's microversion. A version
// or microversion never changes, so a pinned group's plan is read from Onshape once. The chosen
// sketches are part of it, so choosing others plans again.
export const groupRev = (ref: ModelSource, mv: string | undefined) =>
  `${PLAN_VERSION}|${TESS_VERSION}|${ref.kind}|${ref.wvm}:${ref.wvmid}:${ref.eid}:${mv ?? ""}${ref.sketch ? `|${SKETCH_VERSION}:${ref.sketch.studio.eid}:${ref.sketch.chosen.map((s) => s.id).join(",")}` : ""}`;
export const groupKey = (ref: { did: string; eid?: string; kind?: ModelSource["kind"] }) => `${ref.kind === "sketches" ? "sketches:" : ""}${ref.did}:${ref.eid}`;

export function buildRobotModel(robotId: string, memberId: string, deadline: number, kind: BuildKind = "final"): Promise<BuildStep> {
  const asked = Date.now();
  // The time spent waiting for its turn isn't taken from the step's.
  return inTurn(robotId, () => buildInTurn(robotId, memberId, deadline + (Date.now() - asked), kind));
}

async function buildInTurn(robotId: string, memberId: string, deadline: number, kind: BuildKind): Promise<BuildStep> {
  if (!storageConfigured()) throw new StorageNotConfiguredError();
  const sources = await modelSources(robotId, kind);
  if (!sources.length) throw new OnshapeError(kind === "basepart" ? "Sync a Basepart Part Studio or assembly from the Onshape panel first." : "Link this robot's systems to their Onshape assemblies first.");
  // A member pressed Update (or synced a system): the 3D follows on the same calls, or
  // an update late in the day would land without it. Nothing builds a model in the background.
  const client = onshapeClient(memberId, sources[0].baseUrl, { priority: true, flow: "3d-model" });
  try {
    const step = await buildStep(robotId, client, sources, deadline, kind);
    // New parts' shapes are here now: their setup is suggested from them (Harel, 2026-12-31). No Onshape calls.
    // The model is built and saved: a suggestion that fails never fails it.
    if (kind !== "basepart" && step.state === "done" && !step.unchanged) await afterResponse(async () => (await import("@/lib/review/review")).suggestNewParts(robotId, memberId)).catch((err) => reportError("Suggesting new parts' setup failed", err));
    return step;
  } finally {
    logCalls(kind === "basepart" ? "3d-model-basepart" : kind === "bom" ? "3d-model-bom" : "3d-model", client);
  }
}

async function buildStep(robotId: string, client: OnshapeClient, sources: ModelSource[], deadline: number, kind: BuildKind): Promise<BuildStep> {
  const state = await loadState(robotId, kind);
  const save = (s: State) => saveState(robotId, s, kind);

  // 1. Change check: one microversion call per workspace document, all at once. Versions and
  // microversions never change.
  const workspaces = new Map(sources.filter((ref) => ref.wvm === "w").map((ref) => [ref.wvmid, ref.did]));
  const mvs = new Map(
    await Promise.all(
      [...workspaces].map(async ([wvmid, did]) => {
        const mv = await client.json<{ microversion: string }>(`documents/d/${did}/w/${wvmid}/currentmicroversion`);
        return [wvmid, mv.microversion] as const;
      }),
    ),
  );
  const revs = sources.map((ref) => groupRev(ref, mvs.get(ref.wvmid)));
  const rev = sources.map((ref, g) => `${revs[g]}:${ref.group.systemIds.join(",")}`).join("|");
  if (state.built?.rev === rev) {
    return { state: "done", unchanged: true, parts: state.built.placements.length, calls: client.calls };
  }

  // 2. Where every part sits, and which Part Studio files that needs: only the groups whose
  // assembly moved are read again (1 definition each); the others keep their plan.
  let draft = state.draft?.rev === rev ? state.draft : undefined;
  const kept = state.plans ?? {};
  const plans: Record<string, GroupPlan> = {};
  for (const [g, ref] of sources.entries()) if (kept[groupKey(ref)]?.rev === revs[g]) plans[groupKey(ref)] = kept[groupKey(ref)];
  if (!draft) {
    let stale = sources.flatMap((ref, g) => (plans[groupKey(ref)] ? [] : [g]));
    // The Final and BOM models read a system at the same state share its plan: no calls.
    if (stale.length && kind !== "basepart") {
      const other = (await loadState(robotId, kind === "bom" ? "final" : "bom")).plans ?? {};
      for (const g of stale) if (other[groupKey(sources[g])]?.rev === revs[g]) plans[groupKey(sources[g])] = other[groupKey(sources[g])];
      stale = stale.filter((g) => !plans[groupKey(sources[g])]);
    }
    const read = await Promise.allSettled(stale.map((g) => planGroup(client, sources[g], revs[g])));
    for (const [i, g] of stale.entries()) {
      const r = read[i];
      if (r.status === "rejected") continue;
      plans[groupKey(sources[g])] = r.value;
      // A group read at a fixed version or microversion is that version's model: kept for the
      // version tree (snapshotStore.ts).
      await saveSnapshot(robotId, kind === "bom" ? "final" : kind, sources[g], r.value);
    }
    const failed = read.find((r) => r.status === "rejected");
    if (failed) {
      // The systems that were read are kept, so the next try pays only for the others.
      await save({ ...state, plans: { ...kept, ...plans } });
      throw failed.reason;
    }
    draft = mergePlans(sources, plans, rev);
    await save({ ...state, draft, plans });
  }

  // 3. Part Studio meshes and sketch files, eight at a time.
  try {
    await runJobs(client, draft, deadline, () => othersWait(robotId));
  } finally {
    await save({ ...state, draft, plans });
  }

  const done = draft.jobs.filter((j) => j.done).length;
  if (done < draft.jobs.length) return { state: "working", done, total: draft.jobs.length, calls: client.calls };

  const built: Built = {
    rev,
    builtAt: new Date().toISOString(),
    studios: draft.jobs.map((j) => j.key),
    placements: draft.placements,
    groups: draft.groups,
    ...(draft.sketches?.length ? { sketches: draft.sketches } : {}),
    ...(draft.joints?.length ? { joints: draft.joints } : {}),
    ...(draft.relations?.length ? { relations: draft.relations } : {}),
    ...(draft.fixed?.length ? { fixed: draft.fixed } : {}),
  };
  await save({ built, plans });
  return { state: "done", unchanged: false, parts: built.placements.length, calls: client.calls };
}

// The whole model, step after step, on the server (no time limit there since the move off
// Vercel): for work nobody watches in a browser, like a system linked from the Onshape panel.
// The Final brings the BOM model with it.
export async function buildRobotModelFully(robotId: string, memberId: string, ms = 10 * 60_000, kind: BuildKind = "final"): Promise<BuildStep> {
  const until = Date.now() + ms;
  for (;;) {
    const step = await buildRobotModel(robotId, memberId, Math.min(until, Date.now() + 150_000), kind);
    if (step.state === "done" && kind === "final") return buildRobotModelFully(robotId, memberId, Math.max(0, until - Date.now()), "bom");
    if (step.state === "done" || Date.now() > until) return step;
  }
}

// Exports the Part Studio files a plan still needs, eight at a time. A job only starts while
// there is time left to finish it inside the request; the rest waits for the browser's next call.
// A file already in R2 (the same Part Studio revision, shown by another model) costs nothing.
// `yields`: someone waits for this robot's model, so stop early too (after one file each, or two
// builds giving way to each other would never end).
export async function runJobs(client: OnshapeClient, draft: { jobs: Job[] }, deadline: number, yields?: () => boolean) {
  const queue = draft.jobs.filter((j) => !j.done);
  const worker = async () => {
    for (let job = queue.shift(), first = true; job; job = queue.shift(), first = false) {
      if (Date.now() > deadline || (!first && yields?.())) return;
      if (!(await objectExists(job.key))) {
        if (job.sketches) {
          const file = await fetchSketches(client, job.path, job.sketches);
          await putObject(job.key, await gzip(Buffer.from(JSON.stringify(file))), "application/gzip");
        } else {
          const config = job.configuration ? `&configuration=${encodeURIComponent(job.configuration)}` : "";
          const link = job.linkDid ? `&linkDocumentId=${job.linkDid}` : "";
          const meshes = await studioMeshes(client, job.path, `${config}${link}`, job.state ?? null);
          await putObject(job.key, await gzip(encodeMeshes(meshes)), "application/gzip");
        }
      }
      job.done = true;
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
}

// The context a placed Part Studio is read in: a linked document's version or microversion, or
// the assembly's own document as the assembly is read (its workspace, version or microversion).
export function studioContext(s: StudioRef, ref: OnshapeRef): StudioContext | null {
  if (s.did === ref.did && !s.version) return { did: ref.did, wvm: ref.wvm, wvmid: ref.wvmid };
  if (s.version) return { did: s.did, wvm: "v", wvmid: s.version };
  if (s.microversion) return { did: s.did, wvm: "m", wvmid: s.microversion };
  return null;
}

// One group's plan: its assembly's definition (1 call), each Part Studio's revision
// (studioRevisions: 1 call per workspace context, kept for versions and microversions) and one
// export job per Part Studio revision. A file is keyed by the Part Studio's own revision, so a
// Part Studio that didn't change is exported once and shared by every model and Onshape version.
// A Part Studio source is its own parts where they were drawn (its parts list: 1 call, shared
// with the BOM's part data); a sketches-only source has no parts. Chosen Geometry sketches add one
// sketch file job, placed where the assembly puts that Part Studio (where it was drawn, when the
// assembly doesn't place any of its parts).
export async function planGroup(client: OnshapeClient, ref: ModelSource, rev: string): Promise<GroupPlan> {
  const jobs: Job[] = [];
  const jobIndex = new Map<string, number>();
  const placements: GroupPlan["placements"] = [];
  const names: Record<string, string> = {}; // part key → its instance name in Onshape
  const own: StudioRef = { did: ref.did, eid: ref.eid! };
  const sketchStudio: StudioRef | null = ref.sketch ? { did: ref.sketch.studio.did, eid: ref.sketch.studio.eid! } : null;
  const raw =
    ref.kind === "assembly"
      ? await client.json<AssemblyDefinition>(`assemblies/${apiPath(ref)}?includeMateFeatures=true&includeNonSolids=false&includeMateConnectors=false`)
      : null;
  const def = raw ? flattenAssembly(raw) : [];
  const oneName = sharedNames(def);
  // The mates (mates.ts) come in the same answer; only their limits cost calls.
  const mates = raw ? await matesOf(client, ref, raw, def.map((p) => p.path)) : undefined;
  const contexts = [...def.map((p) => p.studio), ...(ref.kind === "partstudio" ? [own] : []), ...(sketchStudio ? [sketchStudio] : [])];
  const revisions = await studioRevisions(client, contexts.flatMap((s) => studioContext(s, ref) ?? []));

  const pathOf = (s: StudioRef) => {
    const same = s.did === ref.did && !s.version;
    return same
      ? `d/${s.did}/${ref.wvm}/${ref.wvmid}/e/${s.eid}`
      : s.version
        ? `d/${s.did}/v/${s.version}/e/${s.eid}`
        : s.microversion
          ? `d/${s.did}/m/${s.microversion}/e/${s.eid}`
          : apiPath({ ...ref, did: s.did, eid: s.eid });
  };
  const elementOf = (s: StudioRef) => {
    const context = studioContext(s, ref);
    return context ? revisions.get(contextKey(context))?.get(s.eid) : undefined;
  };
  // The Part Studio's own state: its element revision, else what the read context names.
  const studioRevOf = (s: StudioRef) => {
    const element = elementOf(s);
    const same = s.did === ref.did && !s.version;
    // Without its element revision, a frozen context still names one state; in a workspace the
    // group's revision does (re-exported whenever the assembly's document changes).
    return element
      ? `e${element}`
      : s.version
        ? `v${s.version}`
        : s.microversion
          ? `m${s.microversion}`
          : same && ref.wvm !== "w"
            ? `${ref.wvm}${ref.wvmid}`
            : rev;
  };
  const add = (job: Job) => {
    let index = jobIndex.get(job.key);
    if (index === undefined) {
      index = jobs.push(job) - 1;
      jobIndex.set(job.key, index);
    }
    return index;
  };

  const jobFor = (s: StudioRef): number => {
    const element = elementOf(s);
    const hash = createHash("sha1")
      .update(`${TESS_VERSION}|${studioRevOf(s)}|${s.configuration ?? ""}`)
      .digest("hex")
      .slice(0, 20);
    return add({
      key: `models/studios/${s.did}/${s.eid}/${hash}.bin.gz`,
      path: pathOf(s),
      ...(element ? { state: studioState(s.did, s.eid, element) } : {}),
      ...(s.configuration ? { configuration: s.configuration } : {}),
      ...(s.did !== ref.did ? { linkDid: ref.did } : {}),
    });
  };

  for (const p of def) {
    const k = partKey(p.studio.did, p.studio.eid, p.partId);
    placements.push({ j: jobFor(p.studio), k, t: p.transform, o: occurrenceId(p.path) });
    if (p.name) names[k] = p.name;
  }
  if (ref.kind === "partstudio") {
    // Every solid part where the Part Studio drew it (flat patterns are drawn by the sheet metal
    // part they come from).
    const j = jobFor(own);
    const element = elementOf(own);
    const parts = await partsList(client, pathOf(own), element ? studioState(own.did, own.eid, element) : null);
    for (const p of parts) {
      if (!p.partId || p.isFlattenedBody || (p.bodyType && p.bodyType !== "solid")) continue;
      const k = partKey(own.did, own.eid, p.partId);
      placements.push({ j, k, t: IDENTITY });
      if (p.name) names[k] = p.name;
    }
  }
  let sketch: GroupPlan["sketch"];
  if (ref.sketch && sketchStudio) {
    const hash = createHash("sha1")
      .update(`${SKETCH_VERSION}|${studioRevOf(sketchStudio)}|${ref.sketch.chosen.map((s) => s.id).join(",")}`)
      .digest("hex")
      .slice(0, 20);
    const j = add({ key: `models/sketches/${sketchStudio.did}/${sketchStudio.eid}/${hash}.json.gz`, path: pathOf(sketchStudio), sketches: ref.sketch.chosen });
    const placed = def.find((p) => p.studio.did === sketchStudio.did && p.studio.eid === sketchStudio.eid);
    sketch = { j, t: placed?.transform ?? IDENTITY, owner: ref.sketch.owner };
  }
  return { rev, jobs, placements, names, ...(sketch ? { sketch } : {}), ...(mates ? { mates } : {}), ...(oneName.length ? { oneName } : {}) };
}

const LIMIT_CALLS = 6; // at most this many assembly elements' limits per group (1 call each)

// The group's mates and, for assembly elements with moving mates, their limits from the features
// list (best effort). One log line says what was found, to check a real assembly's answer.
async function matesOf(client: OnshapeClient, ref: ModelSource, raw: AssemblyDefinition, paths: string[][]): Promise<GroupMates | undefined> {
  let read: ReadMates;
  try {
    read = readMates(raw, paths);
  } catch (err) {
    console.error(`model mates ${ref.eid}: couldn't read them`, err);
    return undefined;
  }
  const kinds = new Map<string, number>();
  for (const f of [...(raw.rootAssembly?.features ?? []), ...(raw.subAssemblies ?? []).flatMap((x) => x.features ?? [])]) {
    const d = f.featureData ?? {};
    const kind = `${f.featureType}${d.mateType ? `:${d.mateType}` : d.relationType ? `:${d.relationType}` : ""}`;
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }
  let calls = 0;
  for (const ask of read.asks.slice(0, LIMIT_CALLS)) {
    const path = limitPath(ref, ask);
    if (!path) continue;
    try {
      calls++;
      applyLimits(read.joints, ask, await client.json(`assemblies/${path}`));
    } catch (err) {
      console.error(`model mates ${ref.eid}: no limits from ${path}`, err instanceof Error ? err.message : err);
    }
  }
  const { joints, relations, bodies, fixed } = read;
  console.log(`model mates ${ref.eid}: ${[...kinds].map(([k, n]) => `${k}=${n}`).join(" ") || "no features"}; bodies=${new Set(bodies.filter((b) => b >= 0)).size} joints=${joints.length} limited=${joints.filter((j) => j.lim).length} relations=${relations?.length ?? 0} fixed=${fixed?.length ?? 0} limitCalls=${calls}`);
  return { bodies, joints, ...(relations?.length ? { relations } : {}), ...(fixed?.length ? { fixed } : {}) };
}

// Where an assembly element's features list is read: the root as the assembly is read, a
// sub-assembly in the same document the same way, one in another document at its microversion.
function limitPath(ref: ModelSource, ask: LimitAsk): string | null {
  if (ask.root) return `${apiPath(ref)}/features`;
  if (!ask.did || !ask.eid) return null;
  const config = ask.configuration && ask.configuration !== "default" ? `configuration=${encodeURIComponent(ask.configuration)}` : "";
  if (ask.did === ref.did) return `d/${ref.did}/${ref.wvm}/${ref.wvmid}/e/${ask.eid}/features${config ? `?${config}` : ""}`;
  if (!ask.microversion) return null;
  return `d/${ask.did}/m/${ask.microversion}/e/${ask.eid}/features?linkDocumentId=${ref.did}${config ? `&${config}` : ""}`;
}

// The robot's plan from its groups' plans: each Part Studio file once, placements by group.
export function mergePlans(sources: { did: string; eid?: string; kind?: ModelSource["kind"]; group: ModelGroup }[], plans: Record<string, GroupPlan>, rev: string): Draft {
  const jobs: Job[] = [];
  const jobIndex = new Map<string, number>();
  const placements: ModelPlacement[] = [];
  const sketches: SketchPlacement[] = [];
  const names: Record<string, string> = {};
  const joints: ModelJoint[] = [];
  const relations: Relation[] = [];
  const fixed: number[] = [];
  let bodyBase = 0; // each group's bodies numbered after the ones before
  sources.forEach((ref, g) => {
    const plan = plans[groupKey(ref)];
    const global = plan.jobs.map((job) => {
      let index = jobIndex.get(job.key);
      if (index === undefined) {
        index = jobs.push({ ...job, done: false }) - 1;
        jobIndex.set(job.key, index);
      }
      return index;
    });
    const m = plan.mates;
    const jointBase = joints.length;
    plan.placements.forEach((p, i) => {
      const b = m?.bodies[i] ?? -1;
      placements.push({ s: global[p.j], k: p.k, t: p.t, g, ...(b >= 0 ? { b: bodyBase + b } : {}), ...(p.o ? { o: p.o } : {}) });
    });
    if (m) {
      for (const j of m.joints) joints.push({ ...j, a: bodyBase + j.a, b: bodyBase + j.b, g });
      for (const r of m.relations ?? []) relations.push({ ...r, from: jointBase + r.from, to: jointBase + r.to });
      for (const b of m.fixed ?? []) fixed.push(bodyBase + b);
      bodyBase += Math.max(-1, ...m.bodies, ...m.joints.flatMap((j) => [j.a, j.b])) + 1;
    }
    if (plan.sketch) sketches.push({ s: global[plan.sketch.j], t: plan.sketch.t, g, owner: plan.sketch.owner });
    Object.assign(names, plan.names);
  });
  return { rev, jobs, placements, groups: sources.map((s) => s.group), names, ...(sketches.length ? { sketches } : {}), ...(joints.length ? { joints } : {}), ...(relations.length ? { relations } : {}), ...(fixed.length ? { fixed } : {}) };
}

// Rebuild model (Harel, 2026-11-18): the next build reads this system's assembly again even when
// Onshape didn't change (its plan is dropped and the built model marked old; it stays shown until
// the new one is in). Part Studio files already in R2 aren't exported again. Returns the robot.
export async function forgetSystemPlan(systemId: string): Promise<string | null> {
  const [sys] = await db.select({ robotId: systems.robotId }).from(systems).where(eq(systems.id, systemId));
  if (!sys) return null;
  return inTurn(sys.robotId, async () => {
    // Both the Final and the BOM model read it again.
    for (const kind of ["final", "bom"] as const) {
      const source = (await modelSources(sys.robotId, kind)).find(ownsSource({ systemId }));
      const state = await loadState(sys.robotId, kind);
      const plans = { ...state.plans };
      if (source) delete plans[groupKey(source)];
      await saveState(sys.robotId, { ...(state.built ? { built: { ...state.built, rev: "" } } : {}), plans }, kind);
    }
    return sys.robotId;
  });
}

// ---------- Update CAD / Update Basepart (Harel, 2026-11-13) ----------
// The Commit window compares one system's (or the robot's own Basepart's) model as it is now in
// Onshape with what the 3D model has. "Now" is the workspace pinned to its current microversion,
// so what the member reviews is exactly what gets committed.

export type ModelOwner = { systemId: string } | { robotId: string };
export const ownsSource = (owner: ModelOwner) => (s: ModelSource) =>
  s.kind !== "sketches" && ("systemId" in owner ? s.group.systemIds.includes(owner.systemId) : s.group.systemIds.length === 0);

export type GroupNow = { now: ModelSource; plan: GroupPlan; old: GroupPlan | null; microversion: string; workspace: OnshapeRef };

// The owner's group read now (its definition or parts list, and its Part Studio revisions: 2–3
// calls, plus 1 for the microversion) and the plan the built model has for it.
export async function planGroupNow(client: OnshapeClient, robotId: string, kind: ModelKind, owner: ModelOwner, workspace: OnshapeRef): Promise<GroupNow> {
  const sources = await modelSources(robotId, kind);
  const source = sources.find(ownsSource(owner));
  // 409: not one of the model's sources (the robot's own Basepart once systems have theirs: only
  // its Geometry sketches are drawn then).
  if (!source || source.did !== workspace.did || source.eid !== workspace.eid) throw new OnshapeError("This isn't drawn in the model on its own.", 409);
  if (workspace.wvm !== "w") throw new OnshapeError("This is linked to a fixed Onshape version, so it can't move. Link its workspace to update it.");
  const { microversion } = await client.json<{ microversion: string }>(`documents/d/${workspace.did}/w/${workspace.wvmid}/currentmicroversion`);
  const now: ModelSource = { ...source, wvm: "m", wvmid: microversion };
  // The update popup's exact count may have just read this same state (peek.ts).
  const plan = takePeek<GroupPlan>(planPeekKey(kind, source, microversion)) ?? (await planGroup(client, now, groupRev(now, undefined)));
  const state = await loadState(robotId, kind);
  return { now, plan, old: state.plans?.[groupKey(source)] ?? null, microversion, workspace };
}

// The update popup's kept plan (peek.ts) of a group read at one microversion.
export const planPeekKey = (kind: ModelKind, source: { did: string; eid?: string; kind?: ModelSource["kind"] }, microversion: string) => `plan:${kind}:${groupKey(source)}@${microversion}`;

// The update popup's exact count (update cost, Harel 2026-12-19): the owner's group read now, as
// planGroupNow does, kept so the check that follows doesn't read it again.
export async function peekGroupNow(client: OnshapeClient, robotId: string, kind: ModelKind, owner: ModelOwner, workspace: OnshapeRef): Promise<GroupNow> {
  const now = await planGroupNow(client, robotId, kind, owner, workspace);
  keepPeek(planPeekKey(kind, now.now, now.microversion), now.plan);
  return now;
}

// A group's plan in the built model, read on its own (the update popup's free estimate: the whole
// state can be far bigger).
export async function keptGroupPlan(robotId: string, kind: ModelKind, owner: ModelOwner): Promise<{ source: ModelSource | null; plan: GroupPlan | null }> {
  const source = (await modelSources(robotId, kind)).find(ownsSource(owner)) ?? null;
  if (!source) return { source, plan: null };
  const [row] = await db
    .select({ plan: sql<GroupPlan | null>`${onshapeCache.payload}->'plans'->${groupKey(source)}` })
    .from(onshapeCache)
    .where(eq(onshapeCache.key, cacheKey(robotId, kind)));
  return { source, plan: row?.plan ?? null };
}

// After the commit: the group's plan read for the Commit window becomes the model's plan at the
// state it was pinned to (the same parts and files), so the rebuild reads nothing again for it.
export function adoptGroupPlan(robotId: string, kind: ModelKind, owner: ModelOwner, plan: GroupPlan): Promise<void> {
  return inTurn(robotId, async () => {
    const sources = await modelSources(robotId, kind);
    const source = sources.find(ownsSource(owner));
    if (!source) return;
    const state = await loadState(robotId, kind);
    await saveState(robotId, { ...state, plans: { ...state.plans, [groupKey(source)]: { ...plan, rev: groupRev(source, undefined) } } }, kind);
  });
}


// Where a BOM version's 3D model is read: the assembly document's own version (a BOM release or a
// followed version), else the microversion the check read. Null: another document's state.
export function bomModelRef(ref: VersionRef | null | undefined, asmDid: string): { wvm: "v" | "m"; wvmid: string } | null {
  if (!ref) return null;
  const own = ref.sources?.[asmDid]?.versionId ?? (ref.did === asmDid ? ref.vid : undefined);
  return own ? { wvm: "v", wvmid: own } : ref.mv && ref.did === asmDid ? { wvm: "m", wvmid: ref.mv } : null;
}
