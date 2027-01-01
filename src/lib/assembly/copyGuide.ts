// Copy one robot's assembly guide to the other of its pair (Harel, 2026-12-29). Robot A is a branch of
// Robot B's Onshape documents, so its parts have the same keys and its copies the same ids: most steps go
// over as they are. What was made again on the branch is found by its number without the letter, by its
// shape, or by its name. Pure; reading and saving are copyGuideSave.ts.
import type { ViewerModel } from "@/components/viewer/types";
import type { StepCamera } from "@/db/schema";
import { copyItem, itemCopy, itemKey } from "./copies";
import { cleanCamera, cleanGuide, emptyGuide, type StepGuide, type Words } from "./guide";
import { nextCode } from "./groups";
import { rekeyGuide } from "./rekey";

export type GuidePart = {
  key: string;
  name: string;
  code: string | null; // its number without the letter (1690-27-421-01)
  shape: string | null;
  cots: boolean;
};

// ---------- Which part is which ----------

// `to`: the part's key on the other robot, null when it isn't there. `changed`: it is, with another shape.
export type PartMatch = { to: string | null; changed: boolean };

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

export function matchParts(from: readonly GuidePart[], to: readonly GuidePart[]): Map<string, PartMatch> {
  const byKey = (list: readonly GuidePart[]) => {
    const out = new Map<string, GuidePart[]>();
    for (const p of list) out.set(p.key, [...(out.get(p.key) ?? []), p]);
    return out;
  };
  const [ours, theirs] = [byKey(from), byKey(to)];
  // Parts that share a key (every length of a standard screw) can't be told apart here, and a bought
  // part's shape is the shop's business.
  const changed = (a: string, b: string) => {
    const [x, y] = [ours.get(a)!, theirs.get(b)!];
    return x.length === 1 && y.length === 1 && !x[0].cots && !!x[0].shape && !!y[0].shape && x[0].shape !== y[0].shape;
  };
  const out = new Map<string, PartMatch>();
  const taken = new Set<string>();
  const take = (a: string, b: string) => {
    out.set(a, { to: b, changed: changed(a, b) });
    taken.add(b);
  };
  for (const key of ours.keys()) if (theirs.has(key)) take(key, key);
  // The rest by a word both sides have once among what's left: two parts with one number say nothing.
  const pair = (word: (p: GuidePart) => string | null) => {
    const once = (list: Map<string, GuidePart[]>, skip: (key: string) => boolean) => {
      const at = new Map<string, Set<string>>();
      for (const [key, rows] of list) if (!skip(key)) for (const w of rows.flatMap((r) => word(r) ?? [])) at.set(w, (at.get(w) ?? new Set()).add(key));
      return at;
    };
    const there = once(theirs, (k) => taken.has(k));
    for (const [w, keys] of once(ours, (k) => out.has(k))) {
      const hits = there.get(w);
      if (keys.size === 1 && hits?.size === 1 && ![...hits].some((k) => taken.has(k)) && ![...keys].some((k) => out.has(k))) take([...keys][0], [...hits][0]);
    }
  };
  pair((p) => p.code);
  pair((p) => (p.shape ? `${p.shape}|${norm(p.name)}` : null));
  pair((p) => p.shape);
  // A made part's name alone ("Part 1") isn't enough; a bought part, or one with no 3D, goes by it.
  pair((p) => (p.cots || p.key.startsWith("id:") ? norm(p.name) : null));
  for (const key of ours.keys()) if (!out.has(key)) out.set(key, { to: null, changed: false });
  return out;
}

// ---------- Which copy is which ----------

export type PlacedCopy = { o: string; at: [number, number, number] }; // where it sits, in metres
export type CopiesOf = ReadonlyMap<string, readonly PlacedCopy[]>;

// Each part's copies and where they sit: of some systems' own groups, or of the whole model (null).
export function placedCopies(model: ViewerModel | null, systemIds: ReadonlySet<string> | null): CopiesOf | null {
  if (!model) return null;
  const out = new Map<string, PlacedCopy[]>();
  for (const p of model.placements) {
    if (!p.o || (systemIds && model.groups && !(model.groups[p.g ?? 0]?.systemIds ?? []).some((id) => systemIds.has(id)))) continue;
    const list = out.get(p.k) ?? [];
    if (!list.some((c) => c.o === p.o)) list.push({ o: p.o, at: [p.t[3], p.t[7], p.t[11]] });
    out.set(p.k, list);
  }
  return out;
}

const SAME_SPOT = 0.005; // m: a part put in again sits where the old one did

// An item (a part, or one copy of it) as the other robot has it. `lost`: nothing there answers to it; it
// stays in the step as it was, so the page keeps asking for it to be taken out.
export function itemMapper(match: ReadonlyMap<string, PartMatch>, from: CopiesOf | null, to: CopiesOf | null) {
  const kept = new Map<string, { item: string; lost: boolean }>();
  const used = new Set<string>();
  const find = (item: string): { item: string; lost: boolean } => {
    const key = match.get(itemKey(item))?.to;
    if (!key) return { item, lost: true };
    const copy = itemCopy(item);
    const there = to?.get(key);
    // A part that robot's 3D doesn't draw says nothing about its copies.
    if (!copy || !there?.length || there.some((c) => c.o === copy)) return { item: copy ? copyItem(key, copy) : key, lost: false };
    const at = from?.get(itemKey(item))?.find((c) => c.o === copy)?.at;
    const near = at && there.map((c) => ({ o: c.o, d: Math.hypot(...c.at.map((v, i) => v - at[i])) })).filter((c) => c.d <= SAME_SPOT && !used.has(copyItem(key, c.o))).sort((a, b) => a.d - b.d)[0];
    return near ? { item: copyItem(key, near.o), lost: false } : { item: copyItem(key, copy), lost: true };
  };
  return (item: string) => {
    const hit = kept.get(item) ?? find(item);
    kept.set(item, hit);
    if (!hit.lost) used.add(hit.item);
    return hit;
  };
}

// ---------- The guide ----------

export type SourceStep = {
  id: string;
  systemId: string | null; // null: the robot's own column
  subCode: string | null;
  position: number;
  kind: "step" | "sub" | "system";
  subRef: string | null;
  systemRef: string | null;
  title: string;
  body: string;
  critical: boolean;
  partKeys: string[];
  stepRefs: string[];
  needs: string[] | null;
  job: Words | null;
  camera: StepCamera | null;
  guide: StepGuide | null;
  draft: boolean;
};
export type SourceSub = { systemId: string; code: string; name: string; position: number };
export type SourceSubPart = { systemId: string; partKey: string; code: string };
type Source = { steps: readonly SourceStep[]; subs: readonly SourceSub[]; subParts: readonly SourceSubPart[] };

// What everyone sees of a guide: a draft isn't checked yet, and neither is what sits in a sub-assembly
// whose own step is one.
export function checkedSteps<T extends Pick<SourceStep, "systemId" | "subCode" | "kind" | "subRef" | "draft">>(steps: readonly T[]): T[] {
  const off = new Set(steps.filter((s) => s.draft && s.kind === "sub").map((s) => `${s.systemId}:${s.subRef}`));
  return steps.filter((s) => !s.draft && !(s.subCode && off.has(`${s.systemId}:${s.subCode}`)));
}

// How the offer counts it: the steps to build, and the sub-assemblies they are in.
export const countGuide = (steps: readonly Pick<SourceStep, "kind">[]) => ({ steps: steps.filter((s) => s.kind !== "sub").length, subs: steps.filter((s) => s.kind === "sub").length });

export type NewStep = Omit<SourceStep, "draft"> & { draft: true };
export type CopiedGuide = { steps: NewStep[]; subs: SourceSub[]; subParts: SourceSubPart[]; look: number; found: boolean };

// `systems`: the other robot's system for each of this one's (the robot's own column stays the robot's).
// `taken`: sub-assembly codes the other system can't use. `robot`: whose guide it is, for the notes.
export function mapGuide(
  { steps: all, subs, subParts }: Source,
  { systems, match, item, names, taken, robot, newId }: { systems: ReadonlyMap<string, string>; match: ReadonlyMap<string, PartMatch>; item: ReturnType<typeof itemMapper>; names: ReadonlyMap<string, string>; taken: Iterable<string>; robot: string; newId: () => string },
): CopiedGuide {
  // One whose system isn't on the other robot has nowhere to go.
  const steps = checkedSteps(all)
    .filter((s) => (!s.systemId || systems.has(s.systemId)) && (!s.systemRef || systems.has(s.systemRef)))
    .sort((a, b) => a.position - b.position);
  const ids = new Map(steps.map((s) => [s.id, newId()]));
  const at = (systemId: string | null) => (systemId ? systems.get(systemId)! : null);

  // The same code where it's free: a sub-assembly keeps its colour from robot to robot.
  const opened = new Set(steps.flatMap((s) => (s.kind === "sub" && s.subRef ? [`${s.systemId}:${s.subRef}`] : [])));
  const codes = new Set(taken);
  const codeOf = new Map<string, string>();
  const newSubs = subs
    .filter((x) => opened.has(`${x.systemId}:${x.code}`))
    .map((x, position) => {
      const code = codes.has(x.code) ? nextCode([...codes, ...subs.map((y) => y.code)]) : x.code;
      codes.add(code);
      codeOf.set(`${x.systemId}:${x.code}`, code);
      return { systemId: at(x.systemId)!, code, name: x.name, position };
    });

  const nameOf = (i: string) => names.get(itemKey(i)) ?? "A part";
  const notTheSame = (i: string) => item(i).lost || !!match.get(itemKey(i))?.changed;
  const held = subParts.filter((x) => codeOf.has(`${x.systemId}:${x.code}`));
  const newParts = new Map(held.flatMap((x) => (item(x.partKey).lost ? [] : [[`${x.systemId}:${item(x.partKey).item}`, { systemId: at(x.systemId)!, partKey: item(x.partKey).item, code: codeOf.get(`${x.systemId}:${x.code}`)! }] as const])));
  const inside = new Set(steps.flatMap((s) => (s.subCode ? s.partKeys.map((k) => `${s.systemId}:${s.subCode}:${k}`) : [])));

  let look = 0;
  const count = new Map<string, number>();
  const out = steps.map((s): NewStep => {
    const column = `${s.systemId}:${s.subCode}`;
    const position = count.get(column) ?? 0;
    count.set(column, position + 1);
    // A sub-assembly's step answers for its parts that no step inside holds.
    const own = s.kind === "sub" ? held.filter((x) => x.systemId === s.systemId && x.code === s.subRef && !inside.has(`${x.systemId}:${x.code}:${x.partKey}`)).map((x) => x.partKey) : s.partKeys;
    const parts = [...new Set(own.filter(notTheSame).map(nameOf))];
    if (parts.length) look++;
    const moved = s.guide && withoutStills(rekeyItemsOf(s.guide, item));
    const guide = cleanGuide(moved);
    return {
      id: ids.get(s.id)!,
      systemId: at(s.systemId),
      subCode: s.subCode && codeOf.get(column)!,
      position,
      kind: s.kind,
      subRef: s.kind === "sub" && s.subRef ? codeOf.get(`${s.systemId}:${s.subRef}`)! : null,
      systemRef: at(s.systemRef),
      title: s.title,
      body: s.body,
      critical: s.critical,
      partKeys: [...new Set(s.partKeys.map((i) => item(i).item))],
      stepRefs: s.stepRefs.flatMap((id) => ids.get(id) ?? []),
      needs: s.needs && s.needs.flatMap((id) => ids.get(id) ?? []),
      job: s.job,
      camera: cleanCamera(s.camera),
      guide: parts.length ? { ...(guide ?? emptyGuide()), copied: { robot, parts } } : guide,
      draft: true,
    };
  });
  return { steps: out, subs: newSubs, subParts: [...newParts.values()], look, found: [...match.values()].some((m) => m.to) };
}

const rekeyItemsOf = (g: StepGuide, item: ReturnType<typeof itemMapper>): StepGuide => rekeyGuide(g, (i) => item(i).item);

// Its stills show the other robot: they are drawn again from this one's own 3D.
const withoutStills = (g: StepGuide): StepGuide => ({
  ...g,
  shots: g.shots.map((x) => ({ ...x, imageKey: null, look: undefined, sig: undefined })),
  flip: g.flip && { ...g.flip, okKey: null, badKey: null, look: undefined, sig: undefined },
});
