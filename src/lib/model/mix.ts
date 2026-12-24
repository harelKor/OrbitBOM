// One model out of two builds: some systems drawn from `other` in place of the same systems in
// `base` (Insert: a system with only BOM updates is drawn at its BOM version, Harel 2026-12-24).
// Studios, rigid bodies and joints are numbered per model, so what comes from `other` is
// renumbered after `base`'s. A group shared with a system that isn't picked stays as it is.
import type { ViewerModel } from "@/components/viewer/types";

export function mixModels<M extends ViewerModel>(base: M, other: M, systemIds: ReadonlySet<string>): M {
  const all = (ids: string[], set: ReadonlySet<string>) => ids.length > 0 && ids.every((id) => set.has(id));
  const taken = new Map<number, number>(); // other's group → its place in the mix
  const covered = new Set<string>();
  (other.groups ?? []).forEach((g, i) => {
    if (!all(g.systemIds, systemIds)) return;
    taken.set(i, (base.groups?.length ?? 0) + taken.size);
    for (const id of g.systemIds) covered.add(id);
  });
  if (!taken.size) return base;
  // Dropped groups keep their place, empty, so the numbers of the others stand.
  const dropped = new Set((base.groups ?? []).flatMap((g, i) => (all(g.systemIds, covered) ? [i] : [])));
  const gone = (g: number | undefined) => g !== undefined && dropped.has(g);
  const s0 = base.studios.length;
  const bodies = [...base.placements.map((p) => p.b ?? -1), ...(base.joints ?? []).flatMap((j) => [j.a, j.b]), ...(base.fixed ?? [])];
  const b0 = bodies.reduce((a, b) => Math.max(a, b), -1) + 1;
  const at = (b: number | undefined) => (b === undefined || b < 0 ? b : b + b0);

  const joints: NonNullable<ViewerModel["joints"]> = [];
  const relations: NonNullable<ViewerModel["relations"]> = [];
  const addJoints = (m: M, keep: (g: number | undefined) => boolean, place: (j: NonNullable<ViewerModel["joints"]>[number]) => NonNullable<ViewerModel["joints"]>[number]) => {
    const index = new Map<number, number>();
    (m.joints ?? []).forEach((j, i) => {
      if (!keep(j.g)) return;
      index.set(i, joints.length);
      joints.push(place(j));
    });
    for (const r of m.relations ?? []) if (index.has(r.from) && index.has(r.to)) relations.push({ ...r, from: index.get(r.from)!, to: index.get(r.to)! });
  };
  addJoints(base, (g) => !gone(g), (j) => j);
  addJoints(other, (g) => g !== undefined && taken.has(g), (j) => ({ ...j, a: at(j.a)!, b: at(j.b)!, g: taken.get(j.g!)! }));

  const fromOther = <T extends { g?: number }>(rows: T[]) => rows.filter((r) => r.g !== undefined && taken.has(r.g)).map((r) => ({ ...r, g: taken.get(r.g!)! }));
  return {
    ...base,
    studios: [...base.studios, ...other.studios],
    keys: [...base.studios.map((_, i) => base.keys?.[i] ?? null), ...other.studios.map((_, i) => other.keys?.[i] ?? null)],
    placements: [...base.placements.filter((p) => !gone(p.g)), ...fromOther(other.placements).map((p) => ({ ...p, s: p.s + s0, ...(p.b !== undefined ? { b: at(p.b) } : {}) }))],
    groups: [...(base.groups ?? []).map((g, i) => (dropped.has(i) ? { ...g, systemIds: [] } : g)), ...[...taken.keys()].map((i) => other.groups![i])],
    joints,
    relations,
    fixed: [...(base.fixed ?? []), ...(other.fixed ?? []).map((b) => b + b0)],
    ...(base.sketches || other.sketches ? { sketches: [...(base.sketches ?? []).filter((x) => !gone(x.g)), ...fromOther(other.sketches ?? [])] } : {}),
  };
}
