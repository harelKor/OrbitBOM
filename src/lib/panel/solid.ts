// Solid systems (Harel, 2027-01-02: "more solid rather than just a view"): the robot's other systems as real geometry
// round the open Part Studio, by Onshape's own "edit in context". What's here is pure; the asking is in solidRun.ts.
// An assembly tab ("Systems around <tab>") holds one part of the Part Studio and the systems, each at its last Update CAD,
// where the robot has them. Everything is in the document itself, so every member who opens the tab has the same.
import type { AssemblyDefinition } from "@/lib/model/assembly";
import type { Context } from "./bridge";
import { canUpdate, type RefMove, type RobotSystem, type Row } from "./wholeRobot";

export const AROUND = "Systems around"; // extension/onshape.js removes only tabs that start with it
export const tabName = (studio: string) => `${AROUND} ${studio}`.slice(0, 120);
export const contextOf = (list: Context[]): Context | null => {
  const ours = list.filter((c) => c.tab.startsWith(AROUND));
  return ours.find((c) => c.on) ?? ours[0] ?? null;
};

// Which systems, at which version: what's in now, and what's wanted.
export type Around = Record<string, string>; // system id -> version id
export const canBeSolid = (s: RobotSystem) => !!s.final && !s.studio && !!s.newest;
export const aroundNow = (rows: Row[]): Around => Object.fromEntries(rows.flatMap((r) => (r.copies[0]?.versionId ? [[r.system.id, r.copies[0].versionId]] : [])));
// The ticked systems at their last Update CAD. One that stands at newer CAD than that keeps it.
export const wantedOf = (rows: Row[], ticked: ReadonlySet<string>): Around =>
  Object.fromEntries(rows.flatMap((r) => (!ticked.has(r.system.id) || !canBeSolid(r.system) ? [] : [[r.system.id, r.copies[0]?.versionId && !canUpdate(r) ? r.copies[0].versionId : r.system.newest!.versionId]])));
export const newer = (rows: Row[]) => rows.filter((r) => r.copies.length > 0 && canUpdate(r));

type Insert = { documentId: string; versionId: string; elementId: string; isAssembly: boolean; isWholePartStudio: boolean };
export type Plan = { remove: string[]; insert: Insert[]; move: RefMove[] };
export function planOf(rows: Row[], want: Around): Plan {
  const plan: Plan = { remove: [], insert: [], move: [] };
  for (const { system, copies } of rows) {
    const versionId = want[system.id];
    if (!versionId || !system.final) plan.remove.push(...copies.map((c) => c.id));
    else if (!copies.length) plan.insert.push({ documentId: system.final.did, versionId, elementId: system.final.eid, isAssembly: true, isWholePartStudio: false });
    else {
      const ref = (v: string | null) => ({ documentId: system.final!.did, elementId: system.final!.eid, ...(v ? { versionId: v } : {}) });
      for (const v of new Set(copies.map((c) => c.versionId))) if (v !== versionId) plan.move.push({ fromReference: ref(v), toReference: ref(versionId) });
    }
  }
  return plan;
}
export const isNothing = (p: Plan) => !p.remove.length && !p.insert.length && !p.move.length;

// The Part Studio's own part in the tab, and a part of a system for the context to hold on to.
export function gripOf(def: AssemblyDefinition, studio: { did: string; eid: string }): { own: string | null; hold: { path: string[]; partId: string } | null } {
  const root = def.rootAssembly;
  const own = root?.instances?.find((i) => i.type === "Part" && i.documentId === studio.did && i.elementId === studio.eid)?.id ?? null;
  const inst = new Map([root, ...(def.subAssemblies ?? [])].flatMap((a) => a?.instances ?? []).map((i) => [i.id, i]));
  for (const o of root?.occurrences ?? []) {
    const path = o.path ?? [];
    const last = inst.get(path.at(-1) ?? "");
    if (path.length > 1 && last?.type === "Part" && last.partId && !o.hidden && !path.some((id) => inst.get(id)?.suppressed)) return { own, hold: { path, partId: last.partId } };
  }
  return { own, hold: null };
}

// The Part Studio's features. `holders`: our connectors, which keep the context. `users`: the member's own ones that stand
// on an edge or face from round it.
type Feature = { featureId: string; featureType: string; name: string; suppressed?: boolean; subFeatures?: Feature[]; parameters?: { parameterId: string; value?: unknown }[] };
export type StudioFeatures = { features?: Feature[] };
const OURS = new RegExp(`^${AROUND}( \\d+)?$`); // Onshape numbers it
const isHolder = (f: Feature) => OURS.test(f.name) && f.featureType === "mateConnector" && !!f.suppressed;
const fromContext = (f: Feature): boolean => (f.featureType === "importForeign" && !!f.parameters?.some((p) => p.parameterId === "isInContext" && p.value === true)) || !!f.subFeatures?.some(fromContext);
export function featuresOf(list: StudioFeatures): { holders: string[]; users: string[] } {
  const all = list.features ?? [];
  return { holders: all.filter(isHolder).map((f) => f.featureId), users: all.filter((f) => !isHolder(f) && fromContext(f)).map((f) => f.name) };
}

// Past this many parts Onshape turns slowly on a laptop's own graphics: 250 took 75 ms a picture, 1,000 took 275
// (measured on a real robot, 2027-01-02).
export const MANY_PARTS = 400;
