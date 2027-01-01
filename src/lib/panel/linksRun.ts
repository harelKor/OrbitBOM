import {
  brokeBetween,
  changesBetween,
  deriveOf,
  derivesIn,
  HUB,
  joinedName,
  hubOf,
  instancesIn,
  clashes,
  newDerive,
  pairParts,
  reached,
  reversed,
  snapOf,
  withMore,
  wordOf,
  type Assembly,
  type Body,
  type Broke,
  type DocLinks,
  type Feature,
  type Features,
  type History,
  type Link,
  type Part,
  type PartChange,
  type Snap,
  type Step,
  type Tab,
  type Taking,
  type Version,
  type Workspace,
} from "./links";

// The links page's work in Onshape, through the member's own page (`call` is the bridge's "call", lib/panel/bridge.ts):
// none of it costs the team's yearly calls. What's asked is in onshape.js' READS and WRITES.
export type Call = <T>(method: "GET" | "POST" | "DELETE", path: string, data?: unknown) => Promise<T>;
export type Ws = { did: string; wid: string };
export type Say = (what: string) => void;

const AT_ONCE = 4;
export async function each<A, B>(list: A[], fn: (a: A) => Promise<B>): Promise<B[]> {
  const out: B[] = new Array(list.length);
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < list.length; i = next++) out[i] = await fn(list[i]);
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, list.length) }, worker));
  return out;
}

// ── Kept on the device ──
// A tab's links are kept under its state (Onshape's element microversion), and a version never changes: opening a
// document again asks only for its list of tabs. Onshape's frame may have no storage: then memory alone.
const memory = new Map<string, unknown>();
const PREFIX = "orbit-links-1:";
function kept<T>(key: string): T | null {
  if (memory.has(key)) return memory.get(key) as T;
  try {
    const text = localStorage.getItem(PREFIX + key);
    if (text) memory.set(key, JSON.parse(text));
  } catch {}
  return (memory.get(key) as T) ?? null;
}
function keep<T>(key: string, value: T, device = true): T {
  memory.set(key, value);
  if (!device) return value;
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Full: everything kept is only a shortcut, except what Put back needs.
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX) && !k.startsWith(`${PREFIX}undo:`)) localStorage.removeItem(k);
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {}
  }
  return value;
}

// ── Reading ──
type Element = { id: string; name: string; elementType: string; microversionId: string };
const studioPath = (w: Ws, eid: string) => `/partstudios/d/${w.did}/w/${w.wid}/e/${eid}`;
const features = (call: Call, w: Ws, eid: string) => call<Features>("GET", `${studioPath(w, eid)}/features?noSketchGeometry=true`);
const f = encodeURIComponent;

const docName = async (call: Call, did: string) => kept<string>(`name:${did}`) ?? keep(`name:${did}`, (await call<{ name: string }>("GET", `/documents/${did}`)).name);

type KeptTab = { mv: string; links: Omit<Link, "tab">[]; holds: string[] };
// The document's tabs and everything they take. About 0.3 s when nothing changed since the last time on this device,
// else one more answer (0.3 to 1 s) per tab that did.
export async function readDoc(call: Call, w: Ws): Promise<DocLinks> {
  const [list, name] = await Promise.all([call<Element[]>("GET", `/documents/d/${w.did}/w/${w.wid}/elements?withThumbnails=false`), docName(call, w.did)]);
  const tabs: Tab[] = list.filter((e) => e.elementType === "PARTSTUDIO" || e.elementType === "ASSEMBLY").map((e) => ({ eid: e.id, name: e.name, studio: e.elementType === "PARTSTUDIO", mv: e.microversionId }));
  const read = await each(tabs, async (t): Promise<KeptTab> => {
    const key = `tab:${w.wid}:${t.eid}`;
    const had = kept<KeptTab>(key);
    if (had?.mv === t.mv) return had;
    const found = t.studio ? { links: derivesIn(t, w.did, await features(call, w, t.eid)), holds: [] } : instancesIn(t, w.did, await call<Assembly>("GET", `/assemblies/d/${w.did}/w/${w.wid}/e/${t.eid}`));
    return keep(key, { mv: t.mv, ...found });
  });
  return { ...w, name, tabs, links: read.flatMap((r, i) => r.links.map((l) => ({ ...l, tab: tabs[i].name }))), holds: Object.fromEntries(tabs.flatMap((t, i) => (t.studio ? [] : [[t.eid, read[i].holds]]))) };
}

const HISTORY_MS = 60_000;
export async function readHistory(call: Call, did: string, fresh = false): Promise<History> {
  const key = `history:${did}`;
  const had = kept<{ at: number; h: History }>(key);
  if (!fresh && had && Date.now() - had.at < HISTORY_MS) return had.h;
  const [versions, workspaces] = await Promise.all([call<Version[]>("GET", `/documents/d/${did}/versions`), call<Workspace[]>("GET", `/documents/d/${did}/workspaces`)]);
  const h: History = {
    versions: versions.map((v) => ({ id: v.id, name: v.name, parent: v.parent ?? v.parents, createdAt: v.createdAt, description: v.description, microversion: v.microversion })),
    workspaces: workspaces.map((x) => ({ id: x.id, name: x.name, parent: x.parent ?? x.parents, canDelete: x.canDelete })),
  };
  keep(key, { at: Date.now(), h }, false);
  return h;
}

type RawPart = { partId: string; name: string; elementId: string; material?: { displayName?: string } | null; isHidden?: boolean };
const toPart = (p: RawPart): Part => ({ partId: p.partId, name: p.name, material: p.material?.displayName ?? null });

// A tab's parts at a version, by name.
export const partsAt = async (call: Call, did: string, vid: string, eid: string): Promise<Part[]> => {
  const key = `parts:${did}:${vid}:${eid}`;
  return kept<Part[]>(key) ?? keep(key, (await call<RawPart[]>("GET", `/parts/d/${did}/v/${vid}/e/${eid}`)).map(toPart));
};
type Bodies = { bodies?: Record<string, Body> };
const withBodies = (parts: Part[], m: Bodies): Part[] => parts.map((p) => ({ ...p, body: m.bodies?.[p.partId] }));
// With their shapes: a few seconds on a big tab, the first time.
async function shapesAt(call: Call, did: string, vid: string, eid: string): Promise<Part[]> {
  const key = `shapes:${did}:${vid}:${eid}`;
  const had = kept<Part[]>(key);
  if (had) return had;
  const [parts, m] = await Promise.all([partsAt(call, did, vid, eid), call<Bodies>("GET", `/partstudios/d/${did}/v/${vid}/e/${eid}/massproperties?massAsGroup=false`)]);
  return keep(key, withBodies(parts, m), false);
}
export async function readChanges(call: Call, did: string, eid: string, from: string, to: string): Promise<PartChange[]> {
  const [a, b] = await Promise.all([shapesAt(call, did, from, eid), shapesAt(call, did, to, eid)]);
  return changesBetween(a, b);
}

// A part's shape at a version, to be drawn over the model (metres, where it was drawn).
type Xyz = { x: number; y: number; z: number };
export async function meshOf(call: Call, at: { did: string; vid: string; eid: string }, partId: string): Promise<{ positions: Float32Array; index: Uint32Array; edges: Float32Array }> {
  const part = `/parts/d/${at.did}/v/${at.vid}/e/${at.eid}/partid/${f(partId)}`;
  const [faces, lines] = await Promise.all([
    call<{ facetPoints: Xyz[]; bodies: { faces: { facets: { indices: number[] }[] }[] }[] }>("GET", `${part}/tessellatedfaces?outputIndexTable=true&outputVertexNormals=false&outputFacetNormals=false&chordTolerance=0.0005`),
    call<{ bodies: { edges: { vertices: Xyz[] }[] }[] }>("GET", `${part}/tessellatededges?chordTolerance=0.0005`),
  ]);
  const flat = (p: Xyz) => [p.x, p.y, p.z];
  return {
    positions: new Float32Array(faces.facetPoints.flatMap(flat)),
    index: new Uint32Array(faces.bodies.flatMap((b) => b.faces.flatMap((x) => x.facets.flatMap((t) => t.indices)))),
    edges: new Float32Array(lines.bodies.flatMap((b) => b.edges.flatMap((e) => e.vertices.slice(1).flatMap((p, i) => [...flat(e.vertices[i]), ...flat(p)])))),
  };
}

// Every part of a document at a version, by tab: one answer.
export type Shelf = { eid: string; name: string; parts: Part[] }[];
export async function partsOfDoc(call: Call, did: string, vid: string): Promise<Shelf> {
  const key = `doc:${did}:${vid}`;
  const had = kept<Shelf>(key);
  if (had) return had;
  const [tabs, parts] = await Promise.all([call<Element[]>("GET", `/documents/d/${did}/v/${vid}/elements?elementType=PARTSTUDIO&withThumbnails=false`), call<RawPart[]>("GET", `/parts/d/${did}/v/${vid}`)]);
  return keep(key, tabs.map((t) => ({ eid: t.id, name: t.name, parts: parts.filter((p) => p.elementId === t.id).map(toPart) })).filter((t) => t.parts.length), false);
}

// Which of a Basepart version's parts are already in, and in which tabs ("tab:part" → tab names). A tab on another
// version is looked up by what its parts are now. A part only in the From Basepart tab has no tab yet: an empty list.
export async function takenParts(call: Call, doc: DocLinks, did: string, vid: string, shelf: Shelf): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const hub = hubOf(doc);
  const inHub: { key: string; name: string }[] = [];
  for (const l of doc.links.filter((x) => x.kind === "derive" && x.did === did && x.vid)) {
    const tab = shelf.find((t) => t.eid === l.srcEid);
    if (!tab) continue;
    const there = l.vid === vid ? null : pairParts(await partsAt(call, did, l.vid!, l.srcEid), tab.parts);
    for (const id of l.ids) {
      const p = there ? there.get(id) : tab.parts.find((x) => x.partId === id);
      if (!p) continue;
      const key = `${l.srcEid}:${p.partId}`;
      if (l.eid === hub?.eid) inHub.push({ key, name: p.name });
      out.set(key, [...(out.get(key) ?? []), ...(l.eid === hub?.eid ? [] : [l.tab])]);
    }
  }
  const from = doc.links.filter((l) => hub && !l.vid && l.srcEid === hub.eid);
  if (!hub || !from.length) return out;
  const names = new Map((await call<RawPart[]>("GET", `/parts/d/${doc.did}/w/${doc.wid}/e/${hub.eid}`)).map((p) => [p.partId, p.name]));
  for (const l of from)
    for (const id of l.ids) {
      const i = inHub.findIndex((x) => x.name === names.get(id) && !out.get(x.key)!.includes(l.tab));
      if (i >= 0) out.get(inHub[i].key)!.push(l.tab);
    }
  return out;
}

const stateAt = async (call: Call, where: string, eid: string) => {
  const mv = (await call<Element[]>("GET", `/documents/d/${where}/elements?elementId=${eid}`)).find((e) => e.id === eid)?.microversionId;
  if (!mv) throw new Error("That tab isn't in this version of the document.");
  return mv;
};

// ── Put back ──
// Onshape's Ctrl+Z doesn't know these changes, so each one leaves here what takes it back, before it's made: also a
// window closed halfway can be put back.
// `moved`: Onshape answered that it did it. `left`: what the Derive took when we left it.
export type UndoStep = { eid: string; tab: string; moves?: Step; moved?: boolean; features?: Feature[]; made?: string; left?: string };
export type Undo = { id: string; at: string; what: string; steps: UndoStep[] };
const undoKey = (w: Ws) => `undo:${w.did}:${w.wid}`;
const KEEP_UNDO = 5;
export const lastUndo = (w: Ws): Undo | null => kept<Undo[]>(undoKey(w))?.at(-1) ?? null;
const saveUndo = (w: Ws, u: Undo) => keep(undoKey(w), [...(kept<Undo[]>(undoKey(w)) ?? []).filter((x) => x.id !== u.id), ...(u.steps.length ? [u] : [])].slice(-KEEP_UNDO));
const dropUndo = (w: Ws, id: string) => keep(undoKey(w), (kept<Undo[]>(undoKey(w)) ?? []).filter((x) => x.id !== id));
const newUndo = (what: string): Undo => ({ id: `${Date.now()}`, at: new Date().toISOString(), what, steps: [] });

const postFeature = (call: Call, w: Ws, eid: string, list: Features, feature: Feature) =>
  call<{ feature?: Feature; featureState?: { featureStatus?: string } }>("POST", `${studioPath(w, eid)}/features/featureid/${f(feature.featureId)}`, { btType: "BTFeatureDefinitionCall-1406", feature, serializationVersion: list.serializationVersion, sourceMicroversion: list.sourceMicroversion });
const move = (call: Call, w: Ws, s: Step) => call("POST", `/elements/d/${w.did}/w/${w.wid}/e/${s.eid}/updatereferences`, { referenceUpdates: s.moves });

// ── Update ──
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Onshape didn't answer.");

async function snap(call: Call, w: Ws, t: Tab): Promise<Snap> {
  if (!t.studio) return snapOf(await call<Features>("GET", `/assemblies/d/${w.did}/w/${w.wid}/e/${t.eid}/features`), []);
  const [list, parts] = await Promise.all([features(call, w, t.eid), call<RawPart[]>("GET", `/parts/d/${w.did}/w/${w.wid}/e/${t.eid}`)]);
  return snapOf(list, parts.map((p) => p.name));
}
const snaps = async (call: Call, doc: DocLinks, eids: string[]) => {
  const tabs = doc.tabs.filter((t) => eids.includes(t.eid));
  return new Map((await each(tabs, async (t) => [t, await snap(call, doc, t).catch(() => null)] as const)).map(([t, s]) => [t.eid, { t, s }]));
};

export type Result = { done: string[]; failed: { tab: string; why: string }[]; broke: Broke[]; unchecked: string[]; ms: number };
// Moves tab after tab (Onshape changes a document one thing at a time), then looks at every tab the change reaches: the
// ones moved, the ones that derive from them, and the assemblies made of them.
export async function update(call: Call, doc: DocLinks, steps: Step[], what: string, say: Say): Promise<Result> {
  const began = Date.now();
  say("Noting how the tabs are now");
  const reach = reached(doc, steps.map((s) => s.eid));
  const before = await snaps(call, doc, reach);
  const undo = newUndo(what);
  const out: Result = { done: [], failed: [], broke: [], unchecked: [], ms: 0 };
  for (const [i, asked] of steps.entries()) {
    const two = clashes(asked, doc.links);
    const s = { ...asked, moves: asked.moves.filter((m) => !two.some((l) => l.did === m.fromReference.documentId && l.srcEid === m.fromReference.elementId)) };
    if (two.length) out.failed.push({ tab: s.tab, why: `${two.map((l) => l.name).join(" and ")} take from the same tab, and Onshape fails that on one version. Put their parts in one Derive first.` });
    if (!s.moves.length) continue;
    say(`Updating ${s.tab} (${i + 1} of ${steps.length})`);
    try {
      const step: UndoStep = { eid: s.eid, tab: s.tab, moves: reversed(s) };
      undo.steps.push(step);
      saveUndo(doc, undo);
      await move(call, doc, s);
      step.moved = true;
      saveUndo(doc, undo);
      out.done.push(s.tab);
    } catch (e) {
      // Kept to put back all the same: an answer that got lost may still have changed the tab, and moving back what
      // never moved does nothing.
      out.failed.push({ tab: s.tab, why: messageOf(e) });
    }
  }
  say("Checking what it did");
  const after = await snaps(call, doc, reach);
  for (const { t, s } of before.values()) {
    const now = after.get(t.eid)?.s;
    if (s && now) out.broke.push(brokeBetween(t, s, now));
    else out.unchecked.push(t.name);
  }
  return { ...out, ms: Date.now() - began };
}

// `w`: the document as it was just read, so what moved on since is told and not passed over in silence (Onshape says
// nothing when there's nothing to move).
export async function putBack(call: Call, w: DocLinks, undo: Undo, say: Say): Promise<{ failed: { tab: string; why: string }[] }> {
  const failed: { tab: string; why: string }[] = [];
  const stands = (s: UndoStep) => s.moves!.moves.some((m) => w.links.some((l) => l.eid === s.eid && l.did === m.fromReference.documentId && l.vid === m.fromReference.versionId && l.srcEid === m.fromReference.elementId));
  for (const s of [...undo.steps].reverse()) {
    say(`Putting ${s.tab} back`);
    try {
      if (s.moves) {
        if (s.moved && !stands(s)) throw new Error("It was moved again since.");
        await move(call, w, s.moves);
      }
      for (const old of s.features ?? []) {
        const list = await features(call, w, s.eid);
        const now = list.features.find((x) => x.featureId === old.featureId);
        // Somebody changed it since: theirs isn't written over.
        if (!now || (s.left && wordOf(now) !== s.left)) throw new Error(`${old.name} was changed since.`);
        await postFeature(call, w, s.eid, list, old);
      }
      if (s.made) {
        const now = (await features(call, w, s.eid)).features.find((x) => x.featureId === s.made);
        if (now && s.left && wordOf(now) !== s.left) throw new Error(`${now.name} was changed since.`);
        if (now) await call("DELETE", `${studioPath(w, s.eid)}/features/featureid/${f(s.made)}`);
      }
    } catch (e) {
      failed.push({ tab: s.tab, why: messageOf(e) });
    }
  }
  if (!failed.length) dropUndo(w, undo.id);
  return { failed };
}

// ── Taking parts ──
export const makeTab = async (call: Call, w: Ws, name: string) => (await call<{ id: string }>("POST", `/partstudios/d/${w.did}/w/${w.wid}`, { name })).id;

type From = { did: string; vid: string | null; eid: string };
// Parts or a sketch into a tab: into the Derive that already takes from there, as two of one source tab and version
// can't stand in a tab, or a new one.
async function take(call: Call, w: Ws, tab: { eid: string; name: string }, from: From, taking: Taking, name: string, undo: Undo): Promise<void> {
  const list = await features(call, w, tab.eid);
  const had = deriveOf(list, w.did, from);
  if (had) {
    const next = withMore(had, taking, joinedName(had.name, name));
    if (next === had) return;
    const step: UndoStep = { eid: tab.eid, tab: tab.name, features: [had] };
    undo.steps.push(step);
    saveUndo(w, undo);
    const r = await postFeature(call, w, tab.eid, list, next);
    if (r.feature) step.left = wordOf(r.feature);
    saveUndo(w, undo);
    if (r.featureState?.featureStatus === "ERROR") throw new Error(`Onshape couldn't add them to ${had.name} in ${tab.name}.`);
    return;
  }
  // On two versions it works, until the next update brings them onto one.
  const other = derivesIn({ eid: tab.eid, name: tab.name }, w.did, list).find((l) => l.did === from.did && l.srcEid === from.eid && l.vid && l.vid !== from.vid);
  if (other) throw new Error(`${other.name} in ${tab.name} already takes from there, at another version. Update it first, or choose another tab.`);
  const mv = await stateAt(call, from.vid ? `${from.did}/v/${from.vid}` : `${w.did}/w/${w.wid}`, from.eid);
  const r = await call<{ feature?: Feature; featureState?: { featureStatus?: string } }>("POST", `${studioPath(w, tab.eid)}/features`, newDerive(name, { ...from, mv }, taking));
  if (!r.feature?.featureId) throw new Error(`Onshape didn't add a Derive to ${tab.name}.`);
  undo.steps.push({ eid: tab.eid, tab: tab.name, made: r.feature.featureId, left: wordOf(r.feature) });
  saveUndo(w, undo);
  if (r.featureState?.featureStatus === "ERROR") throw new Error(`The new Derive in ${tab.name} is in error.`);
}

const shapesNow = async (call: Call, w: Ws, eid: string): Promise<Part[]> => {
  const [parts, m] = await Promise.all([call<RawPart[]>("GET", `/parts/d/${w.did}/w/${w.wid}/e/${eid}`), call<Bodies>("GET", `${studioPath(w, eid)}/massproperties?massAsGroup=false`)]);
  return withBodies(parts.map(toPart), m);
};

export type Picks = { eid: string; tab: string; parts: Part[] }[]; // by the source's tab
export type Dest = { eid: string; name: string } | { name: string }; // with no eid: a new tab
export type Put = { tab: { eid: string; name: string }; missing: string[] };

// Parts of a Basepart version into a tab: through the From Basepart tab (`hub`), or straight.
export async function insertParts(call: Call, doc: DocLinks, base: { did: string; vid: string; name: string }, picks: Picks, dest: Dest, hub: boolean, say: Say): Promise<Put> {
  const undo = newUndo(`Insert from ${base.name}`);
  const tabOf = async (d: Dest) => {
    if ("eid" in d) return d;
    say(`Making the tab ${d.name}`);
    return { eid: await makeTab(call, doc, d.name), name: d.name };
  };
  const wanted = picks.flatMap((p) => p.parts.map((x) => x.name));
  let to: { eid: string; name: string };
  if (!hub) {
    to = await tabOf(dest);
    for (const p of picks) {
      say(`Adding ${p.parts.length} to ${to.name}`);
      await take(call, doc, to, { did: base.did, vid: base.vid, eid: p.eid }, { ids: p.parts.map((x) => x.partId) }, `${base.name}: ${p.tab}`, undo);
    }
  } else {
    const middle = await tabOf(hubOf(doc) ?? { name: HUB });
    for (const p of picks) {
      say(`Adding ${p.parts.length} to ${middle.name}`);
      await take(call, doc, middle, { did: base.did, vid: base.vid, eid: p.eid }, { ids: p.parts.map((x) => x.partId) }, `${base.name}: ${p.tab}`, undo);
    }
    // Their ids in the From Basepart tab are its own. Derived in place, each is the one with the same name, shape and
    // place, so eight belts of one name aren't mixed up.
    say("Finding them there");
    const [now, ...sources] = await Promise.all([shapesNow(call, doc, middle.eid), ...picks.map((p) => shapesAt(call, base.did, base.vid, p.eid))]);
    const all = picks.flatMap((p, i) => sources[i].filter((x) => p.parts.some((y) => y.partId === x.partId)).map((x) => ({ ...x, partId: `${p.eid}:${x.partId}` })));
    const pairs = pairParts(all, now);
    const ids = all.flatMap((x) => pairs.get(x.partId)?.partId ?? []);
    if (!ids.length) throw new Error(`They're in ${middle.name}, but couldn't be found there to go on.`);
    to = await tabOf(dest);
    say(`Adding ${ids.length} to ${to.name}`);
    await take(call, doc, to, { did: doc.did, vid: null, eid: middle.eid }, { ids }, HUB, undo);
  }
  say("Checking");
  const names = (await call<RawPart[]>("GET", `/parts/d/${doc.did}/w/${doc.wid}/e/${to.eid}`)).map((p) => p.name);
  const missing = wanted.filter((n) => {
    const i = names.indexOf(n);
    if (i >= 0) names.splice(i, 1);
    return i < 0;
  });
  return { tab: to, missing };
}

// What another system has to take: the parts of its Final at a version, each once. `off`: its assembly holds it
// somewhere else than where it was drawn, and a Derive comes in where it was drawn.
export type Offer = { did: string; vid: string; eid: string; partId: string; name: string; off: boolean };
export async function offersOf(call: Call, s: { did: string; eid: string; vid: string }): Promise<Offer[]> {
  const key = `offers:${s.did}:${s.vid}:${s.eid}`;
  const had = kept<Offer[]>(key);
  if (had) return had;
  const a = await call<Assembly>("GET", `/assemblies/d/${s.did}/v/${s.vid}/e/${s.eid}`);
  const instances = new Map([a.rootAssembly, ...(a.subAssemblies ?? [])].flatMap((x) => x.instances ?? []).map((i) => [i.id, i]));
  const out = new Map<string, Offer>();
  const home = (t: number[]) => t.every((x, i) => Math.abs(x - (i % 5 === 0 ? 1 : 0)) < 1e-5);
  for (const o of a.rootAssembly.occurrences ?? []) {
    const i = instances.get(o.path.at(-1)!);
    if (i?.type !== "Part" || !i.partId || !i.documentId || !i.elementId || (i.documentId !== s.did && !i.documentVersion)) continue;
    const k = `${i.documentId}:${i.elementId}:${i.partId}`;
    const was = out.get(k);
    out.set(k, { did: i.documentId, vid: i.documentId === s.did ? s.vid : i.documentVersion!, eid: i.elementId, partId: i.partId, name: i.name.replace(/\s*<\d+>$/, ""), off: (was?.off ?? true) && !home(o.transform) });
  }
  return keep(key, [...out.values()].sort((x, y) => Number(x.off) - Number(y.off) || x.name.localeCompare(y.name, undefined, { numeric: true })), false);
}

export type SketchOf = { eid: string; tab: string; id: string; name: string };
export async function sketchesOf(call: Call, did: string, vid: string): Promise<SketchOf[]> {
  const tabs = await call<Element[]>("GET", `/documents/d/${did}/v/${vid}/elements?elementType=PARTSTUDIO&withThumbnails=false`);
  const lists = await each(tabs, (t) => call<Features>("GET", `/partstudios/d/${did}/v/${vid}/e/${t.id}/features?noSketchGeometry=true&includeGeometryIds=false`).catch(() => ({ features: [] }) as Features));
  return lists.flatMap((l, i) => l.features.filter((x) => x.featureType === "newSketch" && !x.suppressed).map((x) => ({ eid: tabs[i].id, tab: tabs[i].name, id: x.featureId, name: x.name })));
}

// A small Derive named for what it takes.
export async function takeFrom(call: Call, w: Ws, tab: { eid: string; name: string }, from: { did: string; vid: string; eid: string }, taking: Taking, name: string): Promise<void> {
  await take(call, w, tab, from, taking, name, newUndo(name));
}

// ── Send to systems ──
export const nothingNew = async (call: Call, w: Ws, newest: Version | undefined) => !!newest?.microversion && (await call<{ microversion?: string }>("GET", `/documents/d/${w.did}/w/${w.wid}/currentmicroversion`)).microversion === newest.microversion;
export const makeVersion = (call: Call, w: Ws, name: string, description: string) => call<Version>("POST", `/documents/d/${w.did}/versions`, { documentId: w.did, workspaceId: w.wid, name, ...(description ? { description } : {}) });
