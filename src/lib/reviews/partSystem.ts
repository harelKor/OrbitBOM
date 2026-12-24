// Which system a part picked in the 3D view belongs to, for the comment about it (Harel, 2026-12-24).
// The model says it best: every copy is drawn in its system's group. The BOM's rows alone miss parts
// that have none (CAD-only parts, a Basepart's), and can't tell which system's copy of a part used in
// several (a bearing) was picked. Pure.
type Model = { groups?: { systemIds: string[] }[]; placements: { k: string; g?: number }[]; sketches?: { key: string; g?: number }[] };

// `key`: the part as the model has it. `g`: the picked copy's group, when known. `rows`: the systems whose
// BOM has the part. Null: the model doesn't say (the robot's own assembly, or it's in several systems).
export function systemOfPart(model: Model | null | undefined, key: string, g: number | undefined, rows: string[]): string | null {
  const groups = model?.groups ?? [];
  const copy = g === undefined ? undefined : groups[g];
  const at = copy
    ? [copy]
    : [...new Set([...(model?.placements ?? []).filter((p) => p.k === key), ...(model?.sketches ?? []).filter((s) => s.key === key)].map((p) => p.g))].flatMap((i) => (i === undefined ? [] : (groups[i] ?? [])));
  const drawn = [...new Set(at.flatMap((x) => x.systemIds))];
  const listed = [...new Set(rows)];
  // Not in any system's own assembly: only the BOM can tell.
  if (!drawn.length) return listed.length === 1 ? listed[0] : null;
  if (drawn.length === 1) return drawn[0];
  // One assembly read for several systems, or copies in several: the one whose BOM has it.
  const both = drawn.filter((s) => listed.includes(s));
  return both.length === 1 ? both[0] : null;
}
