import type { AssemblyDefinition } from "@/lib/model/assembly";
import type { PartChange } from "./links";
import { each, readChanges, readHistory, type Call } from "./linksRun";
import { askAbout, canInsert, canUpdate, changesOf, groupFeature, groupWith, homeward, insertOf, lost, newlyBroken, outOfPlace, reversed, rowsOf, stillThere, systemsGroup, updatesOf, type AsmFeatures, type Change, type RefMove, type RobotSystem, type Row, type Undo } from "./wholeRobot";

// The whole robot's work in Onshape, through the member's own page (`call` is the bridge's): none of it costs the team's
// yearly calls. Every change leaves on the device what takes it back before it's made, as Ctrl+Z doesn't know it.
export type Robot = { did: string; wid: string; eid: string };
export type Seen = { def: AssemblyDefinition; list: AsmFeatures; rows: Row[] };
export type Say = (what: string) => void;

const path = (r: Robot) => `/assemblies/d/${r.did}/w/${r.wid}/e/${r.eid}`;
const why = (e: unknown) => (e instanceof Error ? e.message : "Onshape didn't answer.");

// `where`: a version's own page reads the same way ("v" in place of "w").
export const readAssembly = (call: Call, r: Robot, wvm: "w" | "v" = "w") => call<AssemblyDefinition>("GET", `/assemblies/d/${r.did}/${wvm}/${r.wid}/e/${r.eid}?includeMateFeatures=true`);

export async function readRows(call: Call, systems: RobotSystem[], def: AssemblyDefinition, fresh = false): Promise<Row[]> {
  const dids = askAbout(systems, def);
  const lists = await each(dids, (did) => readHistory(call, did, fresh).catch(() => null));
  return rowsOf(systems, def, new Map(dids.flatMap((did, i) => (lists[i] ? [[did, lists[i]] as const] : []))));
}

export async function look(call: Call, r: Robot, systems: RobotSystem[], fresh = false): Promise<Seen> {
  const [def, list] = await Promise.all([readAssembly(call, r), call<AsmFeatures>("GET", `${path(r)}/features`)]);
  return { def, list, rows: await readRows(call, systems, def, fresh) };
}

// ── Put back ──
const KEEP = 5;
const memory = new Map<string, Undo[]>(); // Onshape's frame may have no storage
const keyOf = (r: Robot) => `orbit-robot-undo:${r.wid}:${r.eid}`;
function undos(r: Robot): Undo[] {
  const key = keyOf(r);
  if (!memory.has(key)) {
    try {
      memory.set(key, JSON.parse(localStorage.getItem(key) ?? "[]") as Undo[]);
    } catch {
      memory.set(key, []);
    }
  }
  return memory.get(key)!;
}
function keep(r: Robot, list: Undo[]) {
  memory.set(keyOf(r), list.slice(-KEEP));
  try {
    localStorage.setItem(keyOf(r), JSON.stringify(list.slice(-KEEP)));
  } catch {}
}
export const lastUndo = (r: Robot): Undo | null => undos(r).at(-1) ?? null;
const push = (r: Robot, u: Undo) => keep(r, [...undos(r), u]);
const replace = (r: Robot, u: Undo) => keep(r, [...undos(r).slice(0, -1), u]);
const drop = (r: Robot) => keep(r, undos(r).slice(0, -1));

// ── Changes ──
// `failed`: the systems it didn't reach. `broken`: mates that held before. `away`: systems no longer in their place.
// `loose`: the new ones are in, but couldn't be grouped.
export type Result = { what: "update" | "insert" | "place" | "back"; done: string[]; failed: string[]; why: string | null; broken: string[]; lost: string[]; away: string[]; loose: string | null; seen: Seen };

const names = (rows: Row[]) => rows.map((r) => r.system.name);
const awayIn = (rows: Row[]) => rows.filter((r) => r.copies.some((c) => c.away)).map((r) => r.system.name);

async function checked(call: Call, r: Robot, systems: RobotSystem[], before: Seen, say: Say, expected: string[] = []) {
  say("Checking the mates");
  const seen = await look(call, r, systems);
  const was = awayIn(before.rows);
  return { broken: newlyBroken(before.list, seen.list), lost: lost(before.def, seen.def, expected), away: awayIn(seen.rows).filter((n) => !was.includes(n)), loose: null, seen };
}

const place = (call: Call, r: Robot, id: string, t: number[], isRelative = false) => call("POST", `${path(r)}/occurrencetransforms`, { isRelative, occurrences: [{ path: [id] }], transform: t });
const move = (call: Call, r: Robot, moves: RefMove[]) => call("POST", `/elements/d/${r.did}/w/${r.wid}/e/${r.eid}/updatereferences`, { referenceUpdates: moves });

// Each system to its newest, in place, all in one change. `ids`: the systems pressed; the robot is read again first, so
// one that somebody else updated meanwhile is left alone.
export async function updateSystems(call: Call, r: Robot, systems: RobotSystem[], ids: string[], say: Say): Promise<Result> {
  say("Noting how the robot is now");
  const before = await look(call, r, systems, true);
  const rows = before.rows.filter((x) => ids.includes(x.system.id) && canUpdate(x));
  const moves = updatesOf(rows);
  if (!moves.length) return { what: "update", done: [], failed: [], why: "Nothing left to update: somebody did it already.", broken: [], lost: [], away: [], loose: null, seen: before };
  push(r, { at: new Date().toISOString(), what: `Update of ${names(rows).join(", ")}`, moves, inserted: [], group: false, placed: [] });
  say(rows.length === 1 ? `Updating ${rows[0].system.name}` : `Updating ${rows.length} systems`);
  let error: string | null = null;
  await move(call, r, moves).catch((e) => (error = why(e)));
  const after = await checked(call, r, systems, before, say);
  // What's in the robot now says what happened: an answer that got lost may still have changed it.
  const reached = (x: Row) => after.seen.rows.some((y) => y.system.id === x.system.id && y.copies.length > 0 && y.copies.every((c) => c.versionId === x.system.newest!.versionId));
  const done = rows.filter(reached);
  if (!done.length) drop(r);
  else if (done.length < rows.length) replace(r, { ...lastUndo(r)!, what: `Update of ${names(done).join(", ")}`, moves: updatesOf(done) });
  const failed = rows.filter((x) => !reached(x));
  return { what: "update", done: names(done), failed: names(failed), why: failed.length ? error : null, ...after };
}

type Inserted = { insertInstanceResponses?: { occurrences?: { path?: string[] }[] }[] };
// Systems into the robot at its origin, then into one mate group, so they can't be dragged apart.
export async function insertSystems(call: Call, r: Robot, systems: RobotSystem[], ids: string[], say: Say): Promise<Result> {
  say("Noting how the robot is now");
  const before = await look(call, r, systems, true);
  const rows = before.rows.filter((x) => ids.includes(x.system.id) && canInsert(x));
  if (!rows.length) return { what: "insert", done: [], failed: [], why: "Nothing left to insert: somebody did it already.", broken: [], lost: [], away: [], loose: null, seen: before };
  say(rows.length === 1 ? `Inserting ${rows[0].system.name}` : `Inserting ${rows.length} systems`);
  let error: string | null = null;
  const sent = await call<Inserted>("POST", `${path(r)}/transformedinstances`, insertOf(rows)).catch((e) => {
    error = why(e);
    return null;
  });
  let added = (sent?.insertInstanceResponses ?? []).flatMap((x) => x.occurrences?.[0]?.path?.[0] ?? []);
  if (added.length !== rows.length) {
    // The answer got lost on the way: what's new in the robot is what went in.
    const had = new Set((before.def.rootAssembly?.instances ?? []).map((i) => i.id));
    const now = await readRows(call, systems, await readAssembly(call, r));
    added = now.filter((x) => rows.some((y) => y.system.id === x.system.id)).flatMap((x) => x.copies.map((c) => c.id)).filter((id) => !had.has(id));
  }
  if (!added.length) return { what: "insert", done: [], failed: names(rows), why: error ?? "Onshape didn't insert them.", broken: [], lost: [], away: [], loose: null, seen: before };
  const old = systemsGroup(before.list);
  const undo: Undo = { at: new Date().toISOString(), what: `Insert of ${names(rows).join(", ")}`, moves: [], inserted: added, group: !old, placed: [] };
  push(r, undo);
  let loose: string | null = null;
  const members = groupWith(before.rows, before.def, before.list, added);
  const ungroup = (id: string) => call("DELETE", `${path(r)}/features/featureid/${encodeURIComponent(id)}`).catch(() => {}); // one group too many holds them as well
  if (members.length > 1)
    try {
      say("Grouping the systems");
      const made = await call<{ feature?: { featureId?: string }; featureState?: { featureStatus?: string } }>("POST", `${path(r)}/features`, groupFeature(members));
      if (!made.feature?.featureId) throw new Error("Onshape didn't make the group.");
      const bad = made.featureState?.featureStatus === "ERROR";
      // The bigger group first, then the old one goes: they're never left with none.
      if (bad || old) await ungroup(bad ? made.feature.featureId : old!.featureId);
      if (bad) throw new Error("Onshape couldn't hold them in one mate group.");
    } catch (e) {
      loose = why(e);
    }
  const after = await checked(call, r, systems, before, say);
  const inside = new Set(after.seen.rows.filter((x) => x.copies.some((c) => added.includes(c.id))).map((x) => x.system.id));
  return { what: "insert", done: names(rows.filter((x) => inside.has(x.system.id))), failed: names(rows.filter((x) => !inside.has(x.system.id))), why: error, ...after, loose };
}

// The last change, back. Refused when the robot doesn't stand as it left it, so nobody's work is taken with it.
export async function putBack(call: Call, r: Robot, systems: RobotSystem[], say: Say): Promise<Result> {
  const undo = lastUndo(r);
  say("Noting how the robot is now");
  const before = await look(call, r, systems, true);
  const none = { what: "back" as const, done: [], failed: [], broken: [], lost: [], away: [], loose: null, seen: before };
  if (!undo || !stillThere(undo, before.def)) {
    if (undo) drop(r);
    return { ...none, why: "The robot was changed since, so it can't be put back from here. Onshape's own history can." };
  }
  say("Putting it back");
  try {
    if (undo.moves.length) await move(call, r, reversed(undo.moves));
    const group = undo.group ? systemsGroup(before.list) : null;
    if (group) await call("DELETE", `${path(r)}/features/featureid/${encodeURIComponent(group.featureId)}`);
    for (const p of undo.placed) await place(call, r, p.id, p.t);
    for (const id of undo.inserted) await call("DELETE", `${path(r)}/instance/nodeid/${encodeURIComponent(id)}`);
  } catch (e) {
    const after = await checked(call, r, systems, before, say, undo.inserted);
    return { ...none, ...after, why: why(e) };
  }
  drop(r);
  const after = await checked(call, r, systems, before, say, undo.inserted);
  return { ...none, ...after, done: [undo.what], why: null, ...(undo.placed.length ? { away: [] } : {}) }; // it was out of place before too
}

// One that was dragged, back to its place; what it's grouped with comes along.
export async function toOrigin(call: Call, r: Robot, systems: RobotSystem[], ids: string[], say: Say): Promise<Result> {
  const before = await look(call, r, systems);
  const copies = before.rows.filter((x) => ids.includes(x.system.id)).flatMap((x) => x.copies.filter((c) => c.away));
  say("Moving it to its place");
  let error: string | null = null;
  push(r, { at: new Date().toISOString(), what: `Move of ${ids.length === 1 ? before.rows.find((x) => x.system.id === ids[0])?.system.name : "the systems"}`, moves: [], inserted: [], group: false, placed: copies.map((c) => ({ id: c.id, t: c.at })) });
  // Looked at again after each: the first brings its whole group along, and then the rest are already there.
  let left = copies;
  for (let i = 0; i < copies.length && left.length; i++) {
    await place(call, r, left[0].id, homeward(left[0].at), true).catch((e) => (error = why(e)));
    const now = rowsOf(systems, await readAssembly(call, r)).flatMap((x) => x.copies);
    left = left.slice(1).flatMap((c) => now.find((x) => x.id === c.id && x.away) ?? []);
  }
  const after = await checked(call, r, systems, before, say);
  const still = new Set(awayIn(after.seen.rows));
  const asked = names(before.rows.filter((x) => ids.includes(x.system.id)));
  if (asked.every((n) => still.has(n))) drop(r);
  return { what: "place", done: asked.filter((n) => !still.has(n)), failed: asked.filter((n) => still.has(n)), why: error ?? (asked.some((n) => still.has(n)) ? "A mate or a group holds it somewhere else." : null), ...after };
}

// ── See changes ──
const systemAt = new Map<string, Promise<AssemblyDefinition>>();
function assemblyAt(call: Call, tab: { did: string; eid: string }, vid: string) {
  const key = `${tab.did}:${vid}:${tab.eid}`;
  let p = systemAt.get(key);
  if (!p) {
    p = call<AssemblyDefinition>("GET", `/assemblies/d/${tab.did}/v/${vid}/e/${tab.eid}`);
    systemAt.set(key, p);
    p.catch(() => systemAt.delete(key));
  }
  return p;
}

// The systems none of whose parts stand where their own CAD has them: a few seconds on a whole robot, so after the list.
export async function misplaced(call: Call, seen: Seen): Promise<string[]> {
  const list = seen.rows.flatMap((r) => (r.copies.length === 1 && r.copies[0].versionId && !r.copies[0].away && !r.copies[0].suppressed ? [{ r, c: r.copies[0] }] : []));
  const out = await each(list, async ({ r, c }) => outOfPlace(seen.def, c.id, await assemblyAt(call, r.system.final!, c.versionId!))).catch(() => []);
  return list.filter((_, i) => out[i]).map(({ r }) => r.system.id);
}

export type Changes = { list: Change[]; unread: string[] }; // `unread`: Part Studios whose shapes couldn't be compared
export async function seeChanges(call: Call, tab: { did: string; eid: string }, from: string, to: string, say: Say): Promise<Changes> {
  say("Reading both versions");
  type Element = { id: string; name: string; microversionId: string };
  const [a, b, was, now] = await Promise.all([
    assemblyAt(call, tab, from),
    assemblyAt(call, tab, to),
    ...[from, to].map((v) => call<Element[]>("GET", `/documents/d/${tab.did}/v/${v}/elements?elementType=PARTSTUDIO&withThumbnails=false`)),
  ] as [Promise<AssemblyDefinition>, Promise<AssemblyDefinition>, Promise<Element[]>, Promise<Element[]>]);
  const used = new Set([a, b].flatMap((d) => [d.rootAssembly, ...(d.subAssemblies ?? [])]).flatMap((x) => x?.instances ?? []).filter((i) => i.documentId === tab.did).map((i) => i.elementId));
  // A Part Studio nobody touched between the two has the same parts in it.
  const touched = now.filter((e) => used.has(e.id) && was.some((o) => o.id === e.id && o.microversionId !== e.microversionId));
  const studios = new Map<string, PartChange[]>();
  const unread: string[] = [];
  let n = 0;
  if (touched.length) say(`Comparing shapes, 0 of ${touched.length}`);
  await each(touched, async (e) => {
    await readChanges(call, tab.did, e.id, from, to).then((c) => studios.set(e.id, c), () => unread.push(e.name));
    say(`Comparing shapes, ${++n} of ${touched.length}`);
  });
  return { list: changesOf(a, b, studios), unread };
}
