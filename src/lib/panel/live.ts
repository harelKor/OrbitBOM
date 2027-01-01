import type { ViewPose } from "@/components/viewer/camera";
import type { SnipStroke } from "@/db/schema";
import type { V3 } from "@/lib/model/topology";
import type { Anchor } from "@/lib/reviews/anchor";
import type { CommentStatus } from "@/lib/reviews/status";
import { newIds } from "@/lib/versions/sameParts";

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
  authorId: string | null;
  avatar: string | null;
  ai: boolean; // Claude wrote it: its words may hold bold, bullets and links
  at: string;
  state: CommentStatus;
  color: string;
  partKey: string | null;
  partName: string | null;
  systemId: string | null;
  systemName: string | null;
  model: LiveLink["model"];
  replies: number;
  thread: { id: string; author: string | null; avatar: string | null; ai: boolean; at: string; body: string }[];
  anchors: Anchor[]; // the faces, edges and corners it's linked to
  pose: ViewPose | null; // the view it was written in
  snip: { url: string | null; w: number; h: number; strokes: SnipStroke[] } | null;
  assignedTo: { id: string; name: string } | null;
  fixedIn: { id: string | null; name: string } | null;
  world: V3 | null; // its point, mm: in the linked assembly's frame
  local: V3 | null; // and in its part's own, when it's known which copy it's on
};

export type LiveLink = { robotId: string; systemId: string | null; model: "final" | "basepart" };
// Who is asking, for what they may do with a comment (lib/reviews/status.ts).
export type LiveMe = { id: string; isMentor: boolean; team: boolean; approver: boolean };
export type Live = {
  me: LiveMe | null;
  link: LiveLink | null; // the tab is this system's (or the whole robot's) assembly or Basepart
  robot: { id: string; name: string; label: string | null } | null;
  systemName: string | null;
  rows: Record<string, LiveRow[]>; // by part key
  comments: LiveComment[];
  word: string;
};

// What we know, under the ids the open tab's parts have now: a newer version of a Derive gives them others, and the BOM
// only learns them at its next Update BOM. `open`: the tab's parts, key and Onshape name.
const plainName = (name: string) => name.replace(/\s*<\d+>$/, "").trim();
export function followOpen(live: Live, open: { key: string; name: string }[]): Live {
  const was = Object.entries(live.rows);
  const ids = newIds(
    { keys: was.map(([k]) => k), names: Object.fromEntries(was.flatMap(([k, rows]) => (rows[0].onshapeName ? [[k, rows[0].onshapeName]] : []))) },
    { keys: open.map((p) => p.key), names: Object.fromEntries(open.map((p) => [p.key, plainName(p.name)])) },
  );
  if (!ids.size) return live;
  const to = (k: string) => ids.get(k) ?? k;
  return {
    ...live,
    rows: Object.fromEntries(was.map(([k, rows]) => [to(k), rows])),
    comments: live.comments.map((c) => ({ ...c, partKey: c.partKey && to(c.partKey), anchors: c.anchors.map((a) => ({ ...a, key: to(a.key) })) })),
  };
}

// The rows of a picked part, the one its Onshape name says first, then the open system's.
export function rowsFor(live: Live, key: string, name: string | null): LiveRow[] {
  const plain = name === null ? null : plainName(name);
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

// The point of a view's middle line that is as far as `near` (mm): a view kept with it opens exactly as the picture
// taken with it, instead of moving the picked point to the middle.
export function middleAt(cam: unknown, near: V3): V3 {
  const v = (cam as Partial<OnshapeCamera> | null)?.view;
  if (!Array.isArray(v) || v.length !== 16 || !v.every((n) => Number.isFinite(n))) return near;
  // The point in the camera's own frame, sideways parts taken off.
  const [x, y] = [0, 1].map((r) => v[r] * near[0] + v[r + 4] * near[1] + v[r + 8] * near[2] + v[r + 12] * 1000);
  return [0, 1, 2].map((k) => near[k] - x * v[k * 4] - y * v[k * 4 + 1]) as V3;
}

// A kept view for Onshape's camera: viewAt the other way. A kept view has no up of its own, as the CAD page's is
// always Z; looking straight down, its up is Y.
export function cameraFor(pose: Pick<ViewPose, "target" | "dir" | "half">): { view: { view: number[] }; at: V3; half: number } {
  const back = ([x, y, z]: V3): V3 => [x, -z, y];
  const unit = (a: V3): V3 => a.map((x) => x / (Math.hypot(...a) || 1)) as V3;
  const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const at = back(pose.target);
  const z = unit(back(pose.dir));
  const x = unit(cross(Math.abs(z[2]) > 0.999 ? [0, 1, 0] : [0, 0, 1], z));
  const y = cross(z, x);
  const eye = at.map((p, k) => p + z[k]) as V3;
  const off = [x, y, z].map((a) => -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]));
  return { view: { view: [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, ...off, 1] }, at: at.map((p) => p * 1000) as V3, half: pose.half * 1000 };
}
