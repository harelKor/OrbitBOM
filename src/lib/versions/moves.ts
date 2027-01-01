// Which parts only moved between two states of a model, for Update CAD's Commit window and its
// interference check (Harel, 2026-12-31). Pure: places are the plans' transforms (row-major, metres).

// The same place to a hundredth of a millimetre, also a metre away from the part's own origin.
// Onshape solves the mates again on every read, so the last digits differ with nothing moved: the
// two places are compared with this slack, never rounded first (a value sitting on the rounding
// edge would flip).
const SAME_M = 1e-5;
const SAME_TURN = 1e-5;

type Place = number[];
export type Shift = [number, number, number];

export const samePlace = (a: Place, b: Place) => {
  for (let i = 0; i < 12; i++) if (Math.abs(a[i] - b[i]) > (i % 4 === 3 ? SAME_M : SAME_TURN)) return false;
  return true;
};

// How many of the copies now sit where no copy sat before (the same places in another order: none).
export function copiesMoved(old: Place[], now: Place[]): number {
  const left = [...old];
  let moved = 0;
  for (const t of now) {
    const i = left.findIndex((o) => samePlace(o, t));
    if (i < 0) moved++;
    else left.splice(i, 1);
  }
  return moved;
}

// Where a copy ends up when its part moved inside its own Part Studio by `d`.
export function shifted(t: Place, d: Shift | undefined): Place {
  if (!d) return t;
  const out = [...t];
  for (const r of [0, 4, 8]) out[r + 3] = t[r + 3] + t[r] * d[0] + t[r + 1] * d[1] + t[r + 2] * d[2];
  return out;
}

// The motion that takes place `a` to place `b` (b · a⁻¹), and a motion put on a place.
function motionOf(a: Place, b: Place): Place {
  const out = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) for (let i = 0; i < 3; i++) out[r * 4 + c] += b[r * 4 + i] * a[c * 4 + i];
  for (let r = 0; r < 3; r++) out[r * 4 + 3] = b[r * 4 + 3] - out[r * 4] * a[3] - out[r * 4 + 1] * a[7] - out[r * 4 + 2] * a[11];
  return out;
}
function moveBy(d: Place, t: Place): Place {
  const out = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) for (let i = 0; i < 4; i++) out[r * 4 + c] += d[r * 4 + i] * t[i * 4 + c];
  return out;
}

export type Moved = { key: string; moved: number; of: number };
// Every part went by one and the same motion. `mm`: how far, null when it also turned.
export type Together = { mm: number | null };

const byKey = (list: { k: string; t: Place }[]) => {
  const out = new Map<string, Place[]>();
  for (const { k, t } of list) {
    const had = out.get(k);
    if (had) had.push(t);
    else out.set(k, [t]);
  }
  return out;
};

// The parts whose copies sit elsewhere now, but for those the window lists anyway (`listed`: added,
// removed, another shape or amount). `shifts`: parts that moved inside their Part Studio, by how much.
export function movedParts(old: { k: string; t: Place }[], now: { k: string; t: Place }[], listed: Set<string>, shifts: Record<string, Shift> = {}): { moved: Moved[]; together: Together | null } {
  const before = byKey(old);
  const parts = [...byKey(now)].flatMap(([key, list]) => {
    const was = before.get(key);
    return was && was.length === list.length && !listed.has(key) ? [{ key, was, is: list.map((t) => shifted(t, shifts[key])) }] : [];
  });
  const moved = parts.flatMap(({ key, was, is }) => {
    const n = copiesMoved(was, is);
    return n ? [{ key, moved: n, of: is.length }] : [];
  });
  return { moved, together: moved.length > 1 ? togetherBy(parts, new Set(moved.map((m) => m.key))) : null };
}

// A whole system shifted: found on the moved part with the fewest copies, then every part has to
// follow it. Said once in the window, instead of a row for each of its parts.
function togetherBy(parts: { key: string; was: Place[]; is: Place[] }[], moved: Set<string>): Together | null {
  const from = parts.filter((p) => moved.has(p.key)).reduce((a, p) => (p.was.length < a.was.length ? p : a));
  for (const to of from.is) {
    const d = motionOf(from.was[0], to);
    if (!parts.every(({ was, is }) => copiesMoved(was.map((t) => moveBy(d, t)), is) === 0)) continue;
    const turned = [0, 1, 2].some((r) => [0, 1, 2].some((c) => Math.abs(d[r * 4 + c] - (r === c ? 1 : 0)) > SAME_TURN));
    return { mm: turned ? null : Math.hypot(d[3], d[7], d[11]) * 1000 };
  }
  return null;
}

// Where the part sits in its Part Studio (its centre of mass, metres), which the shape's fingerprint
// (shape.ts) leaves out. It comes in the same Onshape answer and is kept beside the fingerprints, under
// "@" + part id. A part with no mass may come with zeros, which say nothing.
export function centreOf(b: { centroid?: number[]; hasMass?: boolean }): string | null {
  const c = b.centroid?.slice(0, 3);
  if (c?.length !== 3 || !c.every(Number.isFinite) || (b.hasMass === false && c.every((x) => x === 0))) return null;
  return c.map((x) => x.toFixed(8)).join(",");
}
export const centreKey = (partId: string) => `@${partId}`;

// How far a part went between two kept Part Studio answers (`was`: its id in the older one); null when either doesn't say, or nothing moved.
export function centreShift(before: Record<string, string> | undefined, after: Record<string, string> | undefined, was: string, partId = was): Shift | null {
  const [a, b] = [[before, was] as const, [after, partId] as const].map(([sigs, id]) => sigs?.[centreKey(id)]?.split(",").map(Number));
  if (!a || !b) return null;
  const d: Shift = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  return Math.hypot(...d) > 1e-6 ? d : null;
}
