// The whole robot inside Onshape (Harel, 2027-01-01): which systems stand in the robot's assembly, at which version, and
// what Insert, Update and Put back send. Pure; the asking is in wholeRobotRun.ts.
import type { Clash } from "@/lib/check/types";
import { flattenAssembly, type AssemblyDefinition, type Placement } from "@/lib/model/assembly";
import { branchVersions, idOf, type Branch } from "@/lib/versions/branches";
import { copiesMoved, samePlace } from "@/lib/versions/moves";
import type { History, PartChange } from "./links";

// ── What OrbitParts knows ──
type Tab = { did: string; eid: string };
// A version OrbitParts read a system at: a CAD update or a BOM version. `mv`: the document's state, as two versions of
// one state (an Update CAD, then its BOM release) are the same CAD.
export type KnownVersion = { label: string; at: string; mv: string | null };
export type RobotSystem = {
  id: string;
  name: string;
  final: Tab | null; // its Final assembly
  studio: boolean; // its Final is a Part Studio (a prototype's)
  basepart: Tab | null;
  branch: Branch | null; // Robot A's and Robot B's systems are branches of the same documents
  newest: { versionId: string; label: string; at: string } | null; // its last Update CAD, never half-finished work
  known: Record<string, KnownVersion>;
};
export type WholeRobot = { robotId: string; name: string; label: string | null; systems: RobotSystem[] };

// ── What's in the robot ──
export const AT_ORIGIN = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export type Copy = { id: string; name: string; versionId: string | null; suppressed: boolean; at: number[]; away: boolean }; // `away`: not at the robot's origin
export type State =
  | "no-final" // no assembly linked in OrbitParts
  | "no-cad" // never had an Update CAD or Update BOM at a version
  | "out" // not in the robot
  | "basepart" // its Basepart is in, in place of its Final
  | "inside" // in, but within another assembly of the robot
  | "current"
  | "older"
  | "newer" // at a version made after its last Update CAD
  | "live" // no version: its unfinished design
  | "other" // at a version of the other robot's branch
  | "mixed" // in more than once, at different versions
  | "unknown"; // its version couldn't be looked up
export type Row = { system: RobotSystem; state: State; copies: Copy[]; at: string | null; inside: string | null };

export type Histories = ReadonlyMap<string, History>; // by document

const sameTab = (i: { documentId?: string; elementId?: string }, t: Tab | null) => !!t && i.documentId === t.did && i.elementId === t.eid;
const label = (name: string) => name.replace(/^ROBOT [AB] - /i, "").replace(/ BOM release$/, "");

// The versions whose document has to be asked about: OrbitParts knows the rest.
export function askAbout(systems: RobotSystem[], def: AssemblyDefinition): string[] {
  const out = new Set<string>();
  for (const i of def.rootAssembly?.instances ?? []) {
    const s = systems.find((x) => sameTab(i, x.final));
    if (s && i.documentVersion && !s.known[i.documentVersion]) out.add(s.final!.did);
  }
  return [...out];
}

// A version's place among its system's: null when nobody knows it.
function versionOf(s: RobotSystem, vid: string, h: History | undefined): { label: string; at: string; mine: boolean } | null {
  const known = s.known[vid];
  const v = h?.versions.find((x) => x.id === vid);
  if (known) return { label: known.label, at: v?.createdAt ?? known.at, mine: true };
  if (!v) return null;
  const versions = h!.versions.map((x) => ({ ...x, parent: idOf(x.parent ?? x.parents) }));
  const mine = branchVersions(versions, h!.workspaces.map((w) => ({ id: w.id, name: w.name, parent: idOf(w.parent ?? w.parents) })), s.branch).versions.some((x) => x.id === vid);
  return { label: label(v.name), at: v.createdAt ?? "", mine };
}

function standing(s: RobotSystem, vid: string, h: History | undefined): { state: State; at: string | null } {
  const v = versionOf(s, vid, h);
  if (!v) return { state: "unknown", at: null };
  if (!v.mine) return { state: "other", at: h?.versions.find((x) => x.id === vid)?.name ?? v.label };
  const newest = s.newest!;
  const inDoc = (id: string) => h?.versions.find((x) => x.id === id);
  const sameState = (a?: string | null, b?: string | null) => !!a && a === b;
  if (vid === newest.versionId || sameState(s.known[vid]?.mv, s.known[newest.versionId]?.mv) || sameState(inDoc(vid)?.microversion, inDoc(newest.versionId)?.microversion)) return { state: "current", at: v.label };
  const newestAt = inDoc(newest.versionId)?.createdAt ?? newest.at;
  return { state: Date.parse(v.at) > Date.parse(newestAt) ? "newer" : "older", at: v.label };
}

export function rowsOf(systems: RobotSystem[], def: AssemblyDefinition, histories: Histories = new Map()): Row[] {
  const root = def.rootAssembly;
  const place = new Map((root?.occurrences ?? []).flatMap((o) => (o.path?.length === 1 && o.transform ? [[o.path[0], o.transform] as const] : [])));
  return systems.map((system): Row => {
    const row = { system, copies: [], at: null, inside: null };
    if (!system.final) return { ...row, state: "no-final" };
    const copies = (root?.instances ?? [])
      .filter((i) => sameTab(i, system.final))
      .map((i): Copy => {
        const at = place.get(i.id) ?? AT_ORIGIN;
        return { id: i.id, name: i.name ?? system.name, versionId: i.documentVersion ?? null, suppressed: !!i.suppressed, at, away: !samePlace(at, AT_ORIGIN) };
      });
    if (!copies.length) {
      const holder = (def.subAssemblies ?? []).find((a) => a.instances?.some((i) => sameTab(i, system.final)));
      if (holder) return { ...row, state: "inside", inside: root?.instances?.find((i) => i.documentId === holder.documentId && i.elementId === holder.elementId)?.name?.replace(/\s*<\d+>$/, "") ?? null };
      const base = (root?.instances ?? []).some((i) => sameTab(i, system.basepart));
      return { ...row, state: base ? "basepart" : system.newest ? "out" : "no-cad" };
    }
    const versions = new Set(copies.map((c) => c.versionId));
    if (versions.size > 1) return { ...row, copies, state: "mixed" };
    const [vid] = versions;
    if (!vid) return { ...row, copies, state: "live" };
    const h = histories.get(system.final.did);
    if (!system.newest) return { ...row, copies, state: "no-cad", at: versionOf(system, vid, h)?.label ?? null };
    return { ...row, copies, ...standing(system, vid, h) };
  });
}

// What Update may move: one version in the robot, to the system's own newest. A newer one than its last Update CAD is
// left alone, as is one nobody could look up.
export const canUpdate = (r: Row) => !!r.system.newest && (r.state === "older" || r.state === "other" || r.state === "live");
export const canInsert = (r: Row) => r.state === "out" && !r.system.studio && !!r.system.newest;

// ── What's sent ──
type Ref = { documentId: string; elementId: string; versionId?: string };
export type RefMove = { fromReference: Ref; toReference: Ref };
const refOf = (t: Tab, versionId: string | null): Ref => ({ documentId: t.did, elementId: t.eid, ...(versionId ? { versionId } : {}) });
// One line per version in the robot: every copy at it moves, and stays the same instance, so its mates stay.
export const updatesOf = (rows: Row[]): RefMove[] => rows.filter(canUpdate).map((r) => ({ fromReference: refOf(r.system.final!, r.copies[0].versionId), toReference: refOf(r.system.final!, r.system.newest!.versionId) }));
export const reversed = (moves: RefMove[]): RefMove[] => moves.map((m) => ({ fromReference: m.toReference, toReference: m.fromReference }));

// Every system's assembly stands in the robot's own frame, so the robot's origin is its place.
export const insertOf = (rows: Row[]) => ({
  transformGroups: [{ transform: AT_ORIGIN, instances: rows.filter(canInsert).map((r) => ({ ...refOf(r.system.final!, r.system.newest!.versionId), isAssembly: true, isWholePartStudio: false })) }],
});

// ── The group that holds them together ──
export const GROUP = "Systems";
export type AsmFeature = { featureId: string; featureType: string; name: string; suppressed?: boolean; parameters?: { parameterId: string; queries?: { path?: string[] }[] }[] };
export type AsmFeatures = { features?: AsmFeature[]; featureStates?: Record<string, { featureStatus?: string }> };

export const systemsGroup = (list: AsmFeatures) => list.features?.find((f) => f.featureType === "mateGroup" && f.name === GROUP && !f.suppressed) ?? null;

// The instances that can't be dragged (`held`: fixed, or fastened to the robot itself), and the ones with a mate.
export function heldIn(def: AssemblyDefinition): { held: Set<string>; mated: Set<string> } {
  const held = new Set((def.rootAssembly?.occurrences ?? []).flatMap((o) => (o.fixed && o.path?.length === 1 ? o.path : [])));
  const mated = new Set<string>();
  for (const f of def.rootAssembly?.features ?? []) {
    if (f.suppressed || f.featureType !== "mate") continue;
    const ends = ((f.featureData?.matedEntities ?? []) as { matedOccurrence?: string[] }[]).map((m) => m.matedOccurrence?.[0] ?? null);
    for (const e of ends) if (e) mated.add(e);
    if (f.featureData?.mateType === "FASTENED" && ends.includes(null)) for (const e of ends) if (e) held.add(e);
  }
  return { held, mated };
}

// Who the new ones are grouped with: the group there is, and the systems that don't move anyway, fixed or fastened to the
// robot itself as the team does by hand. With none of those, the ones at the origin with no mate of their own. A system
// that moves in the robot by its mates is never locked.
export function groupWith(rows: Row[], def: AssemblyDefinition, list: AsmFeatures, added: string[]): string[] {
  const { held, mated } = heldIn(def);
  const grouped = (systemsGroup(list)?.parameters ?? []).flatMap((p) => p.queries ?? []).flatMap((q) => (q.path?.length === 1 ? q.path : []));
  const inPlace = rows.flatMap((r) => r.copies).filter((c) => !c.away && !c.suppressed).map((c) => c.id);
  const still = inPlace.filter((id) => held.has(id));
  return [...new Set([...grouped, ...(still.length || grouped.length ? still : inPlace.filter((id) => !mated.has(id))), ...added])];
}
export const groupFeature = (ids: string[]) => ({
  btType: "BTFeatureDefinitionCall-1406",
  feature: {
    btType: "BTMMateGroup-65",
    featureType: "mateGroup",
    name: GROUP,
    parameters: [{ btType: "BTMParameterQueryWithOccurrenceList-67", parameterId: "occurrencesQuery", queries: ids.map((id) => ({ btType: "BTMIndividualOccurrenceQuery-626", path: [id] })) }],
  },
});

// Back to the origin from `t`, as a move from where it is: Onshape takes "to the origin" itself for no move at all.
export function homeward(t: number[]): number[] {
  const d = [t[3], t[7], t[11]];
  const row = (c: number) => [t[c], t[c + 4], t[c + 8], -(t[c] * d[0] + t[c + 4] * d[1] + t[c + 8] * d[2])];
  return [...row(0), ...row(1), ...row(2), 0, 0, 0, 1];
}

// ── After a change ──
const broken = (s: string | undefined) => !!s && s !== "OK" && s !== "INFO";
// The mates that hold no more and did before. Ones already in error aren't this change's doing.
export function newlyBroken(before: AsmFeatures, after: AsmFeatures): string[] {
  return (after.features ?? []).filter((f) => !f.suppressed && broken(after.featureStates?.[f.featureId]?.featureStatus) && !broken(before.featureStates?.[f.featureId]?.featureStatus)).map((f) => f.name);
}
// Instances that were there and aren't. `expected`: taken out on purpose.
export function lost(before: AssemblyDefinition, after: AssemblyDefinition, expected: string[] = []): string[] {
  const now = new Set((after.rootAssembly?.instances ?? []).map((i) => i.id));
  return (before.rootAssembly?.instances ?? []).filter((i) => !now.has(i.id) && !expected.includes(i.id)).map((i) => i.name ?? "?");
}

// What takes a change back. Kept on the device before the change is made.
// `group`: Insert made the first group, which goes with it. `placed`: where the ones put in their place were.
export type Undo = { at: string; what: string; moves: RefMove[]; inserted: string[]; group: boolean; placed: { id: string; t: number[] }[] };
// Whether the robot still stands as the change left it: somebody else's work isn't taken back with it.
export function stillThere(u: Undo, def: AssemblyDefinition): boolean {
  const list = def.rootAssembly?.instances ?? [];
  const has = (r: Ref) => list.some((i) => i.documentId === r.documentId && i.elementId === r.elementId && (i.documentVersion ?? undefined) === r.versionId);
  return u.moves.every((m) => has(m.toReference) && !has(m.fromReference)) && [...u.inserted, ...u.placed.map((p) => p.id)].every((id) => list.some((i) => i.id === id));
}

// Whether a system stands where its own CAD puts it. Wheels, arms and slides may be anywhere, so it's out of place only
// when none of its parts is in its place: a mate to the wrong spot moves the insides and leaves the system itself at 0.
export function outOfPlace(robot: AssemblyDefinition, instanceId: string, own: AssemblyDefinition): boolean {
  const at = new Map((own.rootAssembly?.occurrences ?? []).flatMap((o) => (o.path && o.transform ? [[o.path.join(), o.transform] as const] : [])));
  let seen = 0;
  for (const o of robot.rootAssembly?.occurrences ?? []) {
    if (!o.path || o.path.length < 2 || o.path[0] !== instanceId || !o.transform) continue;
    const t = at.get(o.path.slice(1).join());
    if (!t) continue;
    if (samePlace(o.transform, t)) return false;
    seen++;
  }
  return seen > 0;
}

// ── See changes ──
export type Change = { what: "added" | "removed" | "shape" | "count" | "version" | "moved"; name: string; copies: number; was?: number };
const ORDER: Change["what"][] = ["added", "removed", "shape", "count", "version", "moved"];

// What differs between two states of a system's assembly. Parts go by name within their Part Studio, as their ids change
// whenever a Derive is moved to another version. `studios`: what changed inside the system's own Part Studios, by tab.
export function changesOf(before: AssemblyDefinition, after: AssemblyDefinition, studios: ReadonlyMap<string, PartChange[]>): Change[] {
  const keyOf = (eid: string, did: string, configuration: string | undefined, name: string) => `${did}:${eid}:${configuration ?? ""}:${name}`;
  const renamed = (p: Placement) => studios.get(p.studio.eid)?.find((c) => c.oldId === p.partId && (c.what === "renamed" || c.what === "shape") && c.was)?.name;
  const parts = (def: AssemblyDefinition, old: boolean) => {
    const out = new Map<string, { name: string; eid: string; did: string; list: Placement[] }>();
    for (const p of flattenAssembly(def)) {
      const name = (old && renamed(p)) || p.name || "Part";
      const key = keyOf(p.studio.eid, p.studio.did, p.studio.configuration, name);
      const had = out.get(key);
      if (had) had.list.push(p);
      else out.set(key, { name, eid: p.studio.eid, did: p.studio.did, list: [p] });
    }
    return out;
  };
  const a = parts(before, true);
  const b = parts(after, false);
  const out: Change[] = [];
  for (const [key, x] of b) {
    const was = a.get(key);
    const copies = x.list.length;
    if (!was) {
      out.push({ what: "added", name: x.name, copies });
      continue;
    }
    const inside = (studios.get(x.eid) ?? []).filter((c) => x.list.some((p) => p.partId === c.newId));
    const versions = (l: Placement[]) => [...new Set(l.map((p) => p.studio.version ?? ""))].sort().join();
    if (inside.some((c) => c.what === "shape")) out.push({ what: "shape", name: x.name, copies, ...(was.list.length !== copies ? { was: was.list.length } : {}) });
    else if (was.list.length !== copies) out.push({ what: "count", name: x.name, copies, was: was.list.length });
    // A bought part taken from another version of its own document: whether its shape changed isn't looked into.
    else if (x.list[0].studio.version && versions(was.list) !== versions(x.list)) out.push({ what: "version", name: x.name, copies });
    else {
      const moved = inside.some((c) => c.what === "moved") ? copies : copiesMoved(was.list.map((p) => p.transform), x.list.map((p) => p.transform));
      if (moved) out.push({ what: "moved", name: x.name, copies: moved });
    }
  }
  for (const [key, x] of a) if (!b.has(key)) out.push({ what: "removed", name: x.name, copies: x.list.length });
  return out.sort((x, y) => ORDER.indexOf(x.what) - ORDER.indexOf(y.what) || x.name.localeCompare(y.name, undefined, { numeric: true }));
}

// ── What there is to do ──
// The list in the order it's worked through. `todo` is what the strip shows: a system standing on its unfinished design was
// put in so by hand, so only the page offers to move it.
export type Groups = { update: Row[]; insert: Row[]; fine: Row[]; rest: Row[] };
export function groupsOf(rows: Row[]): Groups {
  const update = rows.filter(canUpdate);
  const insert = rows.filter(canInsert);
  const fine = rows.filter((r) => r.state === "current");
  return { update, insert, fine, rest: rows.filter((r) => ![update, insert, fine].some((l) => l.includes(r))) };
}
export const todoOf = (rows: Row[]): { update: Row[]; insert: Row[] } => ({ update: ["other", "older"].flatMap((state) => rows.filter((r) => canUpdate(r) && r.state === state)), insert: rows.filter(canInsert) });
export function sumUp({ update, insert }: { update: Row[]; insert: Row[] }): string {
  const u = update.length;
  const i = insert.length;
  if (!u) return i === 1 ? "1 system isn't in the robot" : `${i} systems aren't in the robot`;
  return `${u === 1 ? "1 system" : `${u} systems`} to update${i ? `, ${i} not in` : ""}`;
}

// ── The Design check's overlaps between two systems ──
// Only ones somebody has to look at: not a screw in its hole, not marked as fine, and not inside one system.
export function overlapsBetween(clashes: Pick<Clash, "a" | "b" | "expected">[], systemsOf: ReadonlyMap<string, string[]>, ignored: ReadonlySet<string>): { pair: [string, string]; n: number }[] {
  const out = new Map<string, { pair: [string, string]; n: number }>();
  for (const c of clashes) {
    const [a, b] = [systemsOf.get(c.a) ?? [], systemsOf.get(c.b) ?? []];
    if (c.expected || !a.length || !b.length || a.some((x) => b.includes(x)) || ignored.has(c.a < c.b ? `${c.a}|${c.b}` : `${c.b}|${c.a}`)) continue;
    const pair = [a[0], b[0]].sort() as [string, string];
    const had = out.get(pair.join());
    if (had) had.n++;
    else out.set(pair.join(), { pair, n: 1 });
  }
  return [...out.values()].sort((x, y) => y.n - x.n);
}

// The whole robot's numbers in OrbitParts, from its last Design check. `old`: the CAD moved since it ran.
export type RobotNumbersNow = { check: { at: string; old: boolean } | null; kg: number | null; limitKg: number | null; overlaps: { pair: [string, string]; n: number }[] };
