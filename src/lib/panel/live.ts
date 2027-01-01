import type { V3 } from "@/lib/model/topology";

// What the extension's strip inside Onshape knows about the open tab (plan/onshape-extension.md). Pure.

// A BOM row of a part that's in the open tab. A part used in several systems has several.
export type LiveRow = {
  id: string;
  systemId: string;
  systemName: string;
  name: string;
  onshapeName: string | null; // every length of a standard screw shares one key: this tells them apart
  number: string | null;
  status: string; // as shown
  color: string | null; // null: nothing started, no dot
  quantity: number;
  made: number;
  material: string | null;
  thumbUrl: string | null;
  href: string; // its part window in OrbitParts
  // What changing it now means: pieces are being made, are made, or are ordered.
  busy: { kind: "making" | "made" | "ordered"; where: string | null; n: number } | null;
};

export type LiveComment = {
  id: string;
  body: string;
  author: string | null;
  at: string;
  state: string;
  color: string;
  partKey: string | null;
  systemName: string | null;
  replies: number;
  world: V3 | null; // its point, mm: in the linked assembly's frame
  local: V3 | null; // and in its part's own, when it's known which copy it's on
};

export type LiveLink = { robotId: string; systemId: string | null; model: "final" | "basepart" };
export type Live = {
  link: LiveLink | null; // the tab is this system's (or the whole robot's) assembly or Basepart
  robot: { id: string; name: string; label: string | null } | null;
  systemName: string | null;
  rows: Record<string, LiveRow[]>; // by part key
  comments: LiveComment[];
  word: string;
};

// The rows of a picked part, the one its Onshape name says first, then the open system's.
export function rowsFor(live: Live, key: string, name: string | null): LiveRow[] {
  const plain = name?.replace(/\s*<\d+>$/, "").trim() ?? null;
  const score = (r: LiveRow) => (plain && r.onshapeName === plain ? 2 : 0) + (r.systemId === live.link?.systemId ? 1 : 0);
  return [...(live.rows[key] ?? [])].sort((a, b) => score(b) - score(a));
}

// A point between a placed part's own frame and the assembly's, mm. `t`: 4x4, row-major, metres.
export const toWorld = (t: readonly number[], p: V3): V3 => [0, 1, 2].map((r) => t[r * 4] * p[0] + t[r * 4 + 1] * p[1] + t[r * 4 + 2] * p[2] + t[r * 4 + 3] * 1000) as V3;
export const toLocal = (t: readonly number[], p: V3): V3 => {
  const d = [0, 1, 2].map((r) => p[r] - t[r * 4 + 3] * 1000);
  return [0, 1, 2].map((c) => t[c] * d[0] + t[c + 4] * d[1] + t[c + 8] * d[2]) as V3;
};

// Which robot an unlinked tab (a Part Studio, a sub-assembly) is about: the one whose own assembly is in this
// document and workspace (Robot A and Robot B share documents as branches), else the one its parts were read from
// this workspace for, else the newest that isn't Old.
export type RobotGuess = { robotId: string; old: boolean; year: number; here: boolean; sameWorkspace: boolean };
export function pickRobotOf(list: RobotGuess[]): string | null {
  const score = (r: RobotGuess) => (r.here ? 100_000 : 0) + (r.sameWorkspace ? 50_000 : 0) + (r.old ? 0 : 10_000) + r.year;
  return [...list].sort((a, b) => score(b) - score(a))[0]?.robotId ?? null;
}

// Onshape's camera, as its page holds it (4x4, column-major, metres), as the CAD page's view of `at` (mm), so the
// comment opens there from the side it was written from. The CAD page's scene is Y-up: Onshape's x y z is x z -y.
export type OnshapeCamera = { view: number[]; projection: number[]; aspect: number };
export function viewAt(cam: unknown, at: V3): { pose: { target: V3; dir: V3; half: number; projection: "ortho" | "perspective"; aspect: number } } | null {
  const c = cam as Partial<OnshapeCamera> | null;
  const ok = (m: unknown): m is number[] => Array.isArray(m) && m.length === 16 && m.every((n) => Number.isFinite(n));
  if (!c || !ok(c.view) || !ok(c.projection) || !c.projection[5] || !(Number(c.aspect) > 0)) return null;
  const v = c.view;
  const m = at.map((x) => x / 1000) as V3;
  const ortho = c.projection[15] === 1;
  const depth = -(v[2] * m[0] + v[6] * m[1] + v[10] * m[2] + v[14]);
  const half = (ortho ? 1 : depth) / c.projection[5];
  if (!(half > 0)) return null;
  const up = (p: V3): V3 => [p[0], p[2], -p[1]];
  return { pose: { target: up(m), dir: up([v[2], v[6], v[10]]), half, projection: ortho ? "ortho" : "perspective", aspect: Math.round(c.aspect! * 1000) / 1000 } };
}
