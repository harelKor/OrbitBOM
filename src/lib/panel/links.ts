import { idOf, nextVersionName } from "@/lib/versions/branches";
import { derivedFeature } from "@/lib/onshape/insertPlan";

// What a document takes from others, and how to move it to a newer version (Harel, 2027-01-01, plan/onshape-extension.md).
// A Derive from another document stands on a fixed version until somebody moves it; one from a tab of the same document
// follows by itself. Pure: Onshape's answers come from the member's own page (linksRun.ts), nothing here asks.

export type Kind = "derive" | "assembly";
// `vid` null: this document's own tab, live. `ids`: the parts picked, as Onshape finds them in the source now.
// `empty`: picks that find nothing there any more.
export type Link = { eid: string; tab: string; featureId: string; name: string; kind: Kind; did: string; vid: string | null; srcEid: string; ids: string[]; empty: number };
export type Tab = { eid: string; name: string; studio: boolean; mv: string };
// `holds`: for an assembly, this document's own tabs it's made of.
export type DocLinks = { did: string; wid: string; name: string; tabs: Tab[]; links: Link[]; holds: Record<string, string[]> };

// ── Onshape's answers ──
export type Query = { btType: string; nodeId?: string; queryString?: string | null; deterministicIds?: string[] };
export type Parameter = { btType?: string; parameterId: string; namespace?: string; partQuery?: { btType: string; queries: Query[] } };
export type Feature = { featureId: string; featureType: string; name: string; suppressed?: boolean; parameters: Parameter[] };
export type Features = { features: Feature[]; featureStates?: Record<string, { featureStatus?: string }>; serializationVersion?: string; sourceMicroversion?: string };
type Instance = { id: string; type?: string; name: string; partId?: string; documentId?: string; documentVersion?: string; elementId?: string; suppressed?: boolean };
export type Assembly = { rootAssembly: { instances?: Instance[]; occurrences?: { path: string[]; transform: number[] }[] }; subAssemblies?: { instances?: Instance[] }[] };

const sourceParameter = (f: Feature) => f.parameters.find((p) => p.parameterId === "partStudio" && p.namespace);

// "d<doc>::v<version>::e<tab>::m<state>", or "e<tab>::m<state>" for a tab of the same document.
export function readNamespace(ns: string): { did: string | null; vid: string | null; eid: string } | null {
  const at = Object.fromEntries(ns.split("::").map((x) => [x[0], x.slice(1)]));
  return at.e ? { did: at.d ?? null, vid: at.v ?? null, eid: at.e } : null;
}

export function derivesIn(tab: Pick<Tab, "eid" | "name">, did: string, list: Features): Link[] {
  return list.features.flatMap((f) => {
    const p = f.featureType === "importDerived" && !f.suppressed ? sourceParameter(f) : undefined;
    const from = p && readNamespace(p.namespace!);
    if (!from) return [];
    const queries = p.partQuery?.queries ?? [];
    const ids = [...new Set(queries.flatMap((q) => q.deterministicIds ?? []))];
    return [{ eid: tab.eid, tab: tab.name, featureId: f.featureId, name: f.name, kind: "derive" as const, did: from.did ?? did, vid: from.vid, srcEid: from.eid, ids, empty: queries.filter((q) => !q.deterministicIds?.length).length }];
  });
}

// What an assembly holds: one link per other document's tab and version, and the tabs of its own document.
export function instancesIn(tab: Pick<Tab, "eid" | "name">, did: string, a: Assembly): { links: Link[]; holds: string[] } {
  const links = new Map<string, Link>();
  const holds = new Set<string>();
  for (const i of a.rootAssembly.instances ?? []) {
    if (!i.documentId || !i.elementId) continue; // a broken reference: Onshape gives only its name
    if (i.documentId === did && !i.documentVersion) {
      holds.add(i.elementId);
      continue;
    }
    if (!i.documentVersion) continue;
    const key = `${i.documentId}:${i.elementId}:${i.documentVersion}`;
    const l = links.get(key) ?? { eid: tab.eid, tab: tab.name, featureId: key, name: i.name.replace(/\s*<\d+>$/, ""), kind: "assembly" as const, did: i.documentId, vid: i.documentVersion, srcEid: i.elementId, ids: [], empty: 0 };
    if (i.partId && !l.ids.includes(i.partId)) l.ids.push(i.partId);
    links.set(key, l);
  }
  return { links: [...links.values()], holds: [...holds] };
}

// ── Versions and branches ──
export type Version = { id: string; name: string; parent?: unknown; parents?: unknown; createdAt?: string; description?: string | null; microversion?: string };
export type Workspace = { id: string; name: string; parent?: unknown; parents?: unknown; canDelete?: boolean };
export type History = { versions: Version[]; workspaces: Workspace[] };

const parentOf = (x: { parent?: unknown; parents?: unknown }) => idOf(x.parent ?? x.parents);

// A branch's versions, newest first: back from the one its workspace sits on.
export function lineOf(h: History, wid: string): Version[] {
  const byId = new Map(h.versions.map((v) => [v.id, v]));
  const line: Version[] = [];
  const ws = h.workspaces.find((w) => w.id === wid);
  for (let v = byId.get((ws && parentOf(ws)) ?? ""); v && !line.includes(v); v = byId.get(parentOf(v) ?? "")) line.push(v);
  return line;
}

// The branch a link follows. Robot A and Robot B are branches of the same documents, so the source's newest version may be
// the other robot's. OrbitParts knows the robot's own (`want`); otherwise the branch that holds the version taken, and
// where several do (it's from before they split), the document's main one, the only one Onshape doesn't let you delete.
export function branchOf(h: History, held: string[], want: string | null): Version[] {
  if (want && h.workspaces.some((w) => w.id === want)) return lineOf(h, want);
  const lines = h.workspaces.map((w) => ({ main: w.canDelete === false, line: lineOf(h, w.id) })).filter((b) => held.some((v) => b.line.some((x) => x.id === v)));
  return (lines.find((b) => b.main) ?? lines[0])?.line ?? [];
}

// `strays`: links on a version this branch doesn't have (another robot's, or a deleted one). They're told apart, never
// called simply behind: moving them is a choice. `since`: the versions after the oldest one held, newest first.
export type Standing = { newest: Version | null; held: Version[]; behind: Link[]; strays: Link[]; since: Version[] };

// Where a source's links stand. `target`: the version to be on when that isn't simply the branch's newest (a system's last
// committed CAD update, never somebody's half-finished version).
export function standing(links: Link[], h: History, want: string | null, target: string | null = null): Standing {
  const vids = [...new Set(links.flatMap((l) => l.vid ?? []))];
  const line = branchOf(h, vids, want);
  const at = (l: Link) => line.findIndex((v) => v.id === l.vid);
  const to = Math.max(0, target ? line.findIndex((v) => v.id === target) : 0);
  const fixed = line.length ? links.filter((l) => l.vid) : [];
  const behind = fixed.filter((l) => at(l) > to);
  return {
    newest: line[to] ?? null,
    held: vids.map((id) => h.versions.find((v) => v.id === id) ?? { id, name: "a deleted version" }),
    behind,
    strays: fixed.filter((l) => at(l) < 0),
    since: line.slice(to, Math.max(to, ...behind.map(at))),
  };
}

// "ROBOT A - V12 - new rollers" → "ROBOT A - V12": what fits on a line.
export function shortVersion(name: string): string {
  const m = /^(.*?\bV\d+)\b/i.exec(name);
  return m ? m[1] : name.length > 24 ? `${name.slice(0, 23)}…` : name;
}

// The next version's name on a branch, numbered on from its own. `prefix`: a branched robot's, also for its first one.
export const nextName = (line: Version[], prefix = "") => nextVersionName(line, prefix || (line.map((v) => /^(.*?)V\d+\b/i.exec(v.name)?.[1]).find((x) => x !== undefined) ?? ""));

// ── Moving links ──
type Ref = { documentId: string; versionId: string; elementId: string };
export type Move = { fromReference: Ref; toReference: Ref };
export type Step = { eid: string; tab: string; moves: Move[] };

// What one update sends: per tab, each source tab and version it stands on, to the newest. Part Studios before the
// assemblies that are made of them.
export function stepsTo(moving: { link: Link; to: string }[], tabs: Tab[]): Step[] {
  const steps = new Map<string, Step>();
  for (const { link, to } of moving) {
    if (!link.vid || link.vid === to) continue;
    const s = steps.get(link.eid) ?? { eid: link.eid, tab: link.tab, moves: [] };
    if (!s.moves.some((m) => m.fromReference.versionId === link.vid && m.fromReference.elementId === link.srcEid && m.fromReference.documentId === link.did))
      s.moves.push({ fromReference: { documentId: link.did, versionId: link.vid, elementId: link.srcEid }, toReference: { documentId: link.did, versionId: to, elementId: link.srcEid } });
    steps.set(link.eid, s);
  }
  const order = (s: Step) => tabs.findIndex((t) => t.eid === s.eid) + (tabs.find((t) => t.eid === s.eid)?.studio ? 0 : 1000);
  return [...steps.values()].sort((a, b) => order(a) - order(b));
}

export const reversed = (s: Step): Step => ({ ...s, moves: s.moves.map((m) => ({ fromReference: m.toReference, toReference: m.fromReference })) });

// Onshape fails the second Derive of one source tab at one version in a tab, and its parts are gone (tried 2027-01-01:
// made new, moved there, and written back). So these, which a step would bring onto one version, aren't moved.
export function clashes(s: Step, links: Link[]): Link[] {
  const ends = links
    .filter((l) => l.eid === s.eid && l.kind === "derive" && l.vid)
    .map((l) => ({ l, at: `${l.did}:${l.srcEid}:${s.moves.find((m) => m.fromReference.documentId === l.did && m.fromReference.elementId === l.srcEid && m.fromReference.versionId === l.vid)?.toReference.versionId ?? l.vid}` }));
  const moves = (l: Link) => s.moves.some((m) => m.fromReference.documentId === l.did && m.fromReference.elementId === l.srcEid);
  return ends.filter((x) => moves(x.l) && ends.some((y) => y !== x && y.at === x.at)).map((x) => x.l);
}

// The tabs an update reaches: the ones moved, the ones that derive from them live, and the assemblies made of any.
export function reached(doc: DocLinks, moved: string[]): string[] {
  const out = new Set(moved);
  for (let n = -1; n !== out.size; ) {
    n = out.size;
    for (const l of doc.links) if (!l.vid && l.did === doc.did && out.has(l.srcEid)) out.add(l.eid);
    for (const [eid, of] of Object.entries(doc.holds)) if (of.some((e) => out.has(e))) out.add(eid);
  }
  return doc.tabs.filter((t) => out.has(t.eid)).map((t) => t.eid);
}

// ── What a change broke ──
export type Snap = { errors: Record<string, string>; parts: string[] }; // features in error, by id; the tab's part names
export function snapOf(list: Features, parts: string[]): Snap {
  const errors: Record<string, string> = {};
  for (const f of list.features) {
    const x = f as Feature & { message?: { featureId?: string; name?: string } }; // an assembly's are wrapped in some answers
    const id = x.featureId ?? x.message?.featureId;
    if (id && list.featureStates?.[id]?.featureStatus === "ERROR") errors[id] = x.name ?? x.message?.name ?? "A feature";
  }
  return { errors, parts };
}
export type Broke = { eid: string; tab: string; errors: string[]; lost: string[]; before: number; after: number };
const plain = (name: string) => /^Part \d+$/.test(name); // Onshape's own numbering, which moves about

export function brokeBetween(tab: { eid: string; name: string }, a: Snap, b: Snap): Broke {
  const left = [...b.parts];
  const lost = a.parts.filter((n) => {
    const i = left.indexOf(n);
    if (i >= 0) left.splice(i, 1);
    return i < 0 && !plain(n);
  });
  return { eid: tab.eid, tab: tab.name, errors: Object.entries(b.errors).filter(([id]) => !a.errors[id]).map(([, n]) => n), lost, before: a.parts.length, after: b.parts.length };
}
export const isBroken = (b: Broke) => b.errors.length > 0 || b.lost.length > 0 || b.after < b.before;

// ── Which parts changed between two versions of a tab ──
export type Body = { volume?: number[]; periphery?: number[]; principalInertia?: number[]; centroid?: number[]; mass?: number[]; hasMass?: boolean };
export type Part = { partId: string; name: string; material?: string | null; body?: Body };

const near = (a: number | undefined, b: number | undefined) => a === b || (a !== undefined && b !== undefined && Math.abs(a - b) <= 1e-6 * Math.max(Math.abs(a), Math.abs(b)));
// As versions/shape.ts reads a shape: volume, surface and inertia don't change when a part only moves. Inertia is taken
// per mass, so another material isn't another shape.
function sameShape(a: Body, b: Body) {
  const inertia = (x: Body) => (x.hasMass === false || !x.mass?.[0] ? [] : [...(x.principalInertia ?? [])].sort((p, q) => p - q).map((i) => i / x.mass![0]));
  const [p, q] = [inertia(a), inertia(b)];
  return near(a.volume?.[0], b.volume?.[0]) && near(a.periphery?.[0], b.periphery?.[0]) && (!p.length || !q.length || p.every((x, i) => near(x, q[i])));
}
const apart = (a?: Body, b?: Body) => (a?.centroid && b?.centroid ? Math.hypot(...[0, 1, 2].map((i) => a.centroid![i] - b.centroid![i])) * 1000 : 0); // mm
const MOVED_MM = 0.01;

// Which part of `b` each part of `a` is. Ids change when a tab derives again, and eight belts share one name: first the
// same name with the same shape in the same place, then the same id, then the same name nearest by, then a renamed id.
export function pairParts(a: Part[], b: Part[]): Map<string, Part> {
  const out = new Map<string, Part>();
  const free = new Map(b.map((p) => [p.partId, p]));
  const take = (p: Part, hit: Part | undefined) => {
    if (!hit) return;
    out.set(p.partId, hit);
    free.delete(hit.partId);
  };
  const rest = () => a.filter((p) => !out.has(p.partId));
  const twin = (p: Part, x: Part) => x.name === p.name && !!p.body && !!x.body && sameShape(p.body, x.body) && apart(p.body, x.body) < MOVED_MM;
  for (const p of a) take(p, [free.get(p.partId), ...free.values()].find((x) => x && twin(p, x)));
  for (const p of rest()) take(p, free.get(p.partId)?.name === p.name ? free.get(p.partId) : undefined);
  for (const p of rest()) take(p, [...free.values()].filter((x) => x.name === p.name).sort((x, y) => apart(p.body, x.body) - apart(p.body, y.body))[0]);
  for (const p of rest()) take(p, free.get(p.partId));
  return out;
}

export type PartChange = { what: "shape" | "moved" | "removed" | "added" | "renamed" | "material"; name: string; oldId: string | null; newId: string | null; was?: string; mm?: number };
export function changesBetween(a: Part[], b: Part[]): PartChange[] {
  const pairs = pairParts(a, b);
  const out: PartChange[] = [];
  for (const p of a) {
    const q = pairs.get(p.partId);
    const ids = { oldId: p.partId, newId: q?.partId ?? null };
    if (!q) out.push({ what: "removed", name: p.name, ...ids });
    else if (p.body && q.body && !sameShape(p.body, q.body)) out.push({ what: "shape", name: q.name, ...ids, ...(p.name !== q.name ? { was: p.name } : {}) });
    else if (apart(p.body, q.body) >= MOVED_MM) out.push({ what: "moved", name: q.name, ...ids, mm: Math.round(apart(p.body, q.body) * 100) / 100 });
    else if (p.name !== q.name) out.push({ what: "renamed", name: q.name, was: p.name, ...ids });
    else if ((p.material ?? null) !== (q.material ?? null)) out.push({ what: "material", name: q.name, was: p.material ?? "no material", ...ids });
  }
  const used = new Set([...pairs.values()].map((p) => p.partId));
  for (const q of b) if (!used.has(q.partId)) out.push({ what: "added", name: q.name, oldId: null, newId: q.partId });
  return out;
}

// ── The From Basepart tab ──
export const HUB = "From Basepart";
// One tab that holds every Derive of the Basepart; the other tabs derive from it, live (Harel, 2027-01-01).
export const hubOf = (doc: DocLinks): Tab | null => doc.tabs.find((t) => t.studio && t.name.trim().toLowerCase() === HUB.toLowerCase()) ?? null;

// The Derive of a tab that already takes from this source tab at this version (or live).
export const deriveOf = (list: Features, own: string, from: { did: string; vid: string | null; eid: string }) =>
  list.features.find((f) => {
    const at = f.featureType === "importDerived" && !f.suppressed ? readNamespace(sourceParameter(f)?.namespace ?? "") : null;
    return !!at && at.eid === from.eid && at.vid === from.vid && (at.did ?? own) === from.did;
  });

export const idsOf = (f: Feature) => sourceParameter(f)?.partQuery?.queries.flatMap((q) => q.deterministicIds ?? []) ?? [];
// What a Derive takes, in a word: whether it is still as we left it.
export const wordOf = (f: Feature) => `${sourceParameter(f)?.namespace?.split("::m")[0] ?? ""} ${[...idsOf(f)].sort().join()}`;

export type Taking = { ids: string[] } | { sketch: string }; // parts, or a whole sketch by its feature's id
const queryOf = (t: Taking): Query => ("ids" in t ? { btType: "BTMIndividualQuery-138", deterministicIds: t.ids } : { btType: "BTMIndividualQuery-138", queryString: `query=qCreatedBy(makeId("${t.sketch}"), EntityType.BODY);` });

// The same Derive taking more. Only queries are added: a changed version in it would lose parts (that's `updatereferences`' work).
export function withMore(f: Feature, taking: Taking, name = f.name): Feature {
  const more = "ids" in taking ? { ids: taking.ids.filter((id) => !idsOf(f).includes(id)) } : taking;
  if ("ids" in more && !more.ids.length) return f;
  return { ...f, name, parameters: f.parameters.map((p) => (p === sourceParameter(f) ? { ...p, partQuery: { ...p.partQuery!, queries: [...p.partQuery!.queries, queryOf(more)] } } : p)) };
}
// "From 300: top plate" that also takes the roller: "From 300: top plate, roller". A Derive somebody made keeps its name.
export function joinedName(had: string, more: string): string {
  const [from, what] = [more.slice(0, more.indexOf(": ") + 2), more.slice(more.indexOf(": ") + 2)];
  return from.startsWith("From ") && had.startsWith(from) && had.length + what.length < 90 ? `${had}, ${what}` : had;
}

export function newDerive(name: string, from: { did: string; vid: string | null; eid: string; mv: string }, taking: Taking) {
  const made = derivedFeature(name, { did: from.did, eid: from.eid, versionId: from.vid ?? "", microversion: from.mv, partIds: [] });
  const p = made.feature.parameters[0];
  return { ...made, feature: { ...made.feature, parameters: [{ ...p, namespace: from.vid ? p.namespace : `e${from.eid}::m${from.mv}`, partQuery: { ...p.partQuery, queries: [queryOf(taking)] } }] } };
}

// ── Who takes from whom ──
export type Edge = { from: string; to: string }; // document `from` takes geometry of document `to`
// If `taker` takes from `source`, and `source` already stands on `taker` (also through others), a change would go round
// for ever. The chain, from the taker back to itself, or null when it's fine.
export function circleOf(edges: Edge[], taker: string, source: string): string[] | null {
  const seen = new Map<string, string | null>([[source, null]]);
  const queue = [source];
  for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
    if (at === taker) {
      const chain: string[] = [];
      for (let x: string | null = at; x; x = seen.get(x) ?? null) chain.unshift(x);
      return [taker, ...chain];
    }
    for (const e of edges)
      if (e.from === at && !seen.has(e.to)) {
        seen.set(e.to, at);
        queue.push(e.to);
      }
  }
  return null;
}

// ── What OrbitParts' server says about a document (lib/data/onshapeLinks.ts) ──
// A system's Final or Basepart. `newest`: a Final's last committed update.
export type KnownSource = { did: string; wid: string; eid: string; systemId: string | null; system: string; model: "final" | "basepart"; newest: { vid: string; name: string } | null };
export type UsedBy = { did: string; wid: string; name: string; robot: string | null; tab: string; feature: string; kind: Kind; srcEid: string; vid: string | null; version: string | null; parts: string[] };
export type LinksAnswer = {
  here: { robotId: string; robot: string; systemId: string | null; system: string; model: "final" | "basepart"; prefix: string } | null;
  can: boolean; // the CAD Team and admins change links
  sources: KnownSource[];
  usedBy: UsedBy[];
  edges: Edge[];
  names: Record<string, string>;
};
export type SentLink = { eid: string; featureId: string; tab: string; name: string; kind: Kind; did: string; srcEid: string; vid: string | null; version: string | null; parts: string[] };
