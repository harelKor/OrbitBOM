// Two versions of a model drawn together (plan/cad-versions.md, Harel 2026-11-17): the newer one's
// parts under their own keys, the older one's under OLD + key, in one scene. What changed is found
// in the browser from the kept files: a part only on one side was added or removed; one whose
// copies sit elsewhere moved; one whose Part Studio file differs is compared by its mesh
// (`shapeSig`), since another part of the same Part Studio may be what changed. No Onshape calls.
import { sortChanges, type CadChange } from "./cadDiff";
import { newIds } from "./sameParts";

export const OLD = "~";
export const isOld = (k: string) => k.startsWith(OLD);
export const plainKey = (k: string) => (isOld(k) ? k.slice(OLD.length) : k);

export type VersionChange = CadChange;

// The older side's parts that Onshape gave another id since: their key there to the one they have now.
export const idsSince = (placements: { k: string }[], names: Record<string, string>) => {
  const keys = (old: boolean) => placements.flatMap((p) => (isOld(p.k) === old ? [plainKey(p.k)] : []));
  return newIds({ keys: keys(true), names }, { keys: keys(false), names });
};

type Placement = { s: number; k: string; t: number[] };

// Copies' places, rounded to a hundredth of a mm, sorted: the same set in both versions is no move.
const placeOf = (p: Placement) => p.t.map((x, i) => (i % 4 === 3 && i < 12 ? Math.round(x * 1e5) : Math.round(x * 1e4))).join(",");
const placesOf = (list: Placement[]) => list.map(placeOf).sort().join("|");

export function diffVersions(model: { keys: (string | null)[]; placements: Placement[] }, names: Record<string, string>, shapeSig?: (key: string) => string | null): VersionChange[] {
  const newer = new Map<string, Placement[]>();
  const older = new Map<string, Placement[]>();
  const ids = idsSince(model.placements, names);
  for (const p of model.placements) {
    const side = isOld(p.k) ? older : newer;
    const k = isOld(p.k) ? (ids.get(plainKey(p.k)) ?? plainKey(p.k)) : p.k;
    side.set(k, [...(side.get(k) ?? []), p]);
  }
  const file = (p: Placement) => model.keys[p.s] ?? "";
  const name = (k: string) => names[k] ?? k.slice(k.lastIndexOf(":") + 1);
  const out: VersionChange[] = [];
  for (const [k, a] of newer) {
    const b = older.get(k);
    if (!b) {
      out.push({ key: k, name: name(k), change: "added", geometry: false, after: { file: file(a[0]), k } });
      continue;
    }
    const sameFile = file(a[0]) === file(b[0]);
    let geometry = false;
    let note: string | undefined;
    if (!sameFile) {
      const s1 = shapeSig?.(k) ?? null;
      const s0 = shapeSig?.(b[0].k) ?? null;
      if (!s0 || !s1) [geometry, note] = [true, "Shape not compared"];
      else geometry = s0 !== s1;
    }
    const moved = a.length === b.length && placesOf(a) !== placesOf(b);
    const count = a.length !== b.length ? { from: b.length, to: a.length } : undefined;
    if (!geometry && !moved && !count) continue;
    out.push({
      key: k,
      name: name(k),
      change: "modified",
      geometry,
      ...(count ? { count } : {}),
      ...(moved ? { moved, note: note ?? "Moved" } : note ? { note } : {}),
      before: { file: file(b[0]), k: b[0].k },
      after: { file: file(a[0]), k },
    });
  }
  for (const [k, b] of older) if (!newer.has(k)) out.push({ key: k, name: name(k), change: "removed", geometry: false, before: { file: file(b[0]), k: OLD + k } });
  return sortChanges(out);
}

// The same changes as a list to read, system by system (Harel, 2026-12-29: "What changed" only said how
// many). Each system is compared with itself: a screw two systems share is listed under the one that
// changed. A part's copies are one row.
export type ChangeRow = {
  key: string;
  old?: string; // its key in the older version, when Onshape gave it another since
  name: string;
  kind: "added" | "changed" | "removed" | "moved";
  copies: number; // in the newer version; a removed part's in the older one
  was?: number; // copies before, when their number changed
  shape: boolean; // its shape changed too ("changed" with only `was`: just the number)
  unsure?: boolean; // its file differs and the shapes couldn't be compared
  moved?: number; // copies that sit somewhere else now
};
export type SystemChanges = { id: string; name: string; whole: "added" | "removed" | null; rows: ChangeRow[] };

const KINDS: ChangeRow["kind"][] = ["added", "changed", "removed", "moved"];

export function changesBySystem(
  model: { keys: (string | null)[]; placements: (Placement & { g?: number })[]; groups?: { systemIds: string[]; name: string }[] },
  older: number[], // the groups that are the older version's
  names: Record<string, string>,
  shapeSig?: (key: string) => string | null,
): SystemChanges[] {
  const old = new Set(older);
  const groups = model.groups ?? [];
  const idOf = (g: number) => groups[g]?.systemIds.join("+") || "robot";
  const systems = new Map<string, { name: string; now: boolean; then: boolean; placements: Placement[] }>();
  groups.forEach((group, g) => {
    const s = systems.get(idOf(g)) ?? { name: group.name.replace(/ \(older\)$/, ""), now: false, then: false, placements: [] };
    if (old.has(g)) s.then = true;
    else s.now = true;
    systems.set(idOf(g), s);
  });
  for (const p of model.placements) systems.get(idOf(p.g ?? 0))?.placements.push(p);
  const out: SystemChanges[] = [];
  for (const [id, s] of systems) {
    const at = new Map<string, string[]>();
    for (const p of s.placements) at.set(p.k, [...(at.get(p.k) ?? []), placeOf(p)]);
    const rows = diffVersions({ keys: model.keys, placements: s.placements }, names, shapeSig).map((c): ChangeRow => {
      const now = at.get(c.key) ?? [];
      const then = [...(at.get(c.before?.k ?? OLD + c.key) ?? [])];
      if (c.change !== "modified") return { key: c.key, name: c.name, kind: c.change, copies: (c.change === "added" ? now : then).length, shape: false };
      const moved = now.filter((x) => {
        const i = then.indexOf(x);
        if (i < 0) return true;
        then.splice(i, 1);
        return false;
      }).length;
      return {
        key: c.key,
        ...(c.before && plainKey(c.before.k) !== c.key && { old: plainKey(c.before.k) }),
        name: c.name,
        kind: c.geometry || c.count ? "changed" : "moved",
        copies: now.length,
        shape: c.geometry,
        ...(c.count && { was: c.count.from }),
        ...(c.geometry && c.note === "Shape not compared" && { unsure: true }),
        ...(c.moved && { moved }),
      };
    });
    if (!rows.length) continue;
    rows.sort((x, y) => KINDS.indexOf(x.kind) - KINDS.indexOf(y.kind) || x.name.localeCompare(y.name, undefined, { numeric: true }));
    out.push({ id, name: s.name, whole: s.now && s.then ? null : s.now ? "added" : "removed", rows });
  }
  return out.sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }));
}
