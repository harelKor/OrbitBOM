// Which of a robot's parts is in front of the camera (Harel, 2026-12-28: the same Scan for BOM parts). Scan's
// eye has read every part's 3D mesh drawn from all round (components/viewer/partLooks.ts); the camera's own looks
// are compared with those, the last few frames together. The photo is laid level first, as the drawn views
// are, and tried both ways up, since a level part can still be upside down. Pure maths, no pictures.
//
// Measured on simulated shop photos of real robot parts: plan/item-recognition.md.
import { EYE_DIM } from "./eye";
import { unpackLooks, type Look } from "./looks";

// The model and the views a mesh is read with. Looks of two of these can't be compared: change either and
// every shape is read again.
export const PART_EYE = "dinov2s-face24";
export const PART_VIEWS = 24;
export const MAX_PART_LEARNED = 12; // looks kept per shape from people's picks, the newest

export type Vec3 = [number, number, number];
// `looks`: the drawn views (packViews). `learned`: from people's picks (packLooks in looks.ts).
export type ShapeLooks = { shape: string; size: number[]; looks: string; learned: string[] };
// A BOM part as the matcher needs it. A bought part goes by its inventory item.
export type ScanPart = { id: string; shape: string; robotId: string; itemId: string | null };

// A shape's drawn views are kept at 4 bits a number (4.6 KB for the 24): as good as 8 when measured, and half the
// download for a phone on the shop's Wi-Fi. Each number is -7..7, stored + 8, two to a byte.
const VIEW_BYTES = EYE_DIM / 2;
export function packViews(looks: Look[]): string {
  const bytes = new Uint8Array(looks.length * VIEW_BYTES);
  looks.forEach((v, k) => {
    let top = 0;
    for (const x of v) top = Math.max(top, Math.abs(x));
    const step = (top || 1) * 0.6; // the few biggest numbers are cut short, so the rest keep their steps
    for (let i = 0; i < EYE_DIM; i++) {
      const n = Math.max(-7, Math.min(7, Math.round((v[i] / step) * 7))) + 8;
      bytes[k * VIEW_BYTES + (i >> 1)] |= i % 2 ? n : n << 4;
    }
  });
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function unpackViews(packed: string): Look[] {
  const s = atob(packed);
  return Array.from({ length: Math.floor(s.length / VIEW_BYTES) }, (_, k) =>
    unit(Float32Array.from({ length: EYE_DIM }, (_, i) => ((s.charCodeAt(k * VIEW_BYTES + (i >> 1)) >> (i % 2 ? 0 : 4)) & 15) - 8)),
  );
}
// A whole shape's views, from a browser.
export const goodViews = (packed: string): boolean => packed.length === Math.ceil((PART_VIEWS * VIEW_BYTES) / 3) * 4 && /^[A-Za-z0-9+/]+={0,2}$/.test(packed);

// A part picture is named by its mesh: "h" (once "g") and the mesh's hash. Null: not one of those.
export const shapeOf = (thumbnailRev: string | null | undefined): string | null => /^[gh]([0-9a-f]{16})$/.exec(thumbnailRev ?? "")?.[1] ?? null;

// Where a mesh is looked at from, by the box round it (its three sides in x, y, z): a part lies on its widest
// face, so each of the two gets nine views (straight, leaning, leaning more); the rest see its edges. Unit
// vectors, the way the camera looks.
export function partViews(box: Vec3): Vec3[] {
  const order = [0, 1, 2].sort((a, b) => box[a] - box[b]);
  const axis = (i: number): Vec3 => [0, 1, 2].map((k) => (k === order[i] ? 1 : 0)) as Vec3;
  const n = axis(0);
  const w = axis(1);
  const u = axis(2);
  const mix = (a: number, b: number, c: number): Vec3 => [0, 1, 2].map((i) => n[i] * a + u[i] * b + w[i] * c) as Vec3;
  const out: Vec3[] = [];
  for (const s of [1, -1]) {
    out.push(mix(s, 0, 0));
    for (const [lean, from] of [[24, 0], [46, 45]])
      for (let k = 0; k < 4; k++) {
        const t = (lean * Math.PI) / 180;
        const a = ((from + k * 90) * Math.PI) / 180;
        out.push(mix(s * Math.cos(t), Math.sin(t) * Math.cos(a), Math.sin(t) * Math.sin(a)));
      }
    out.push(mix(0, 0, s), mix(0, s, 0), mix(0, 0.6, s * 0.8));
  }
  return out;
}

// The part's three sides as someone with a ruler finds them, longest first, in the positions' own unit. A part
// lies askew in some Part Studios, so its box is turned about its thin side to where it's smallest.
export function sidesOf(positions: ArrayLike<number>[], box: Vec3): Vec3 {
  const [n, w, u] = [0, 1, 2].sort((a, b) => box[a] - box[b]);
  let best: Vec3 = [box[u], box[w], box[n]];
  let area = box[u] * box[w] * 0.95; // as it lies, unless turning it clearly fits it better
  for (let deg = 2; deg < 90; deg += 2) {
    const c = Math.cos((deg * Math.PI) / 180);
    const s = Math.sin((deg * Math.PI) / 180);
    let a0 = Infinity;
    let a1 = -Infinity;
    let b0 = Infinity;
    let b1 = -Infinity;
    for (const p of positions)
      for (let i = 0; i < p.length; i += 3) {
        const a = p[i + u] * c + p[i + w] * s;
        const b = -p[i + u] * s + p[i + w] * c;
        if (a < a0) a0 = a;
        if (a > a1) a1 = a;
        if (b < b0) b0 = b;
        if (b > b1) b1 = b;
      }
    if ((a1 - a0) * (b1 - b0) < area) {
      area = (a1 - a0) * (b1 - b0);
      best = [a1 - a0, b1 - b0, box[n]];
    }
  }
  return best.sort((a, b) => b - a);
}

// The square that holds a part once its long side lies level, in the mask's own pixels: turn by `angle` round
// (cx, cy), then it's `side` across. `aspect`: how high the part is for its length.
export type Level = { angle: number; cx: number; cy: number; side: number; aspect: number };
export function levelOf(mask: ArrayLike<number>, w: number, h: number, room = 1.18): Level | null {
  let n = 0;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < w * h; i++)
    if (mask[i] >= 0.5) {
      n++;
      mx += i % w;
      my += (i / w) | 0;
    }
  if (n < 12) return null;
  mx /= n;
  my /= n;
  let xx = 0;
  let yy = 0;
  let xy = 0;
  for (let i = 0; i < w * h; i++)
    if (mask[i] >= 0.5) {
      const x = (i % w) - mx;
      const y = ((i / w) | 0) - my;
      xx += x * x;
      yy += y * y;
      xy += x * y;
    }
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  let u0 = Infinity;
  let u1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  for (let i = 0; i < w * h; i++)
    if (mask[i] >= 0.5) {
      const x = (i % w) - mx;
      const y = ((i / w) | 0) - my;
      const u = x * c + y * s;
      const v = -x * s + y * c;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
  const u = (u0 + u1) / 2;
  const v = (v0 + v1) / 2;
  const long = Math.max(u1 - u0, v1 - v0) + 1;
  return { angle, cx: mx + u * c - v * s + 0.5, cy: my + u * s + v * c + 0.5, side: long * room, aspect: (Math.min(u1 - u0, v1 - v0) + 1) / long };
}

const dot = (a: Look, b: Look) => {
  let s = 0;
  for (let i = 0; i < EYE_DIM; i++) s += a[i] * b[i];
  return s;
};
const unit = (v: Look): Look => {
  const s = Math.sqrt(dot(v, v)) || 1;
  return v.map((x) => x / s);
};

export type PartFrame = { like: Float32Array; sure: Float32Array }; // a number per shape
const TRUSTED = 3; // picks

// Every shape as the matcher holds it. What all the drawn views have in common (a grey thing on white) is
// taken off first, so it's the differences that are compared.
export function partShelf(rows: ShapeLooks[]) {
  const all = rows.map((r) => ({ own: unpackViews(r.looks), learned: r.learned.flatMap(unpackLooks) }));
  const mean = new Float32Array(EYE_DIM);
  let n = 0;
  for (const r of all)
    for (const v of r.own) {
      n++;
      for (let i = 0; i < EYE_DIM; i++) mean[i] += v[i];
    }
  // With a handful of shapes the common part is the shapes themselves: left in.
  const enough = rows.length >= 20;
  for (let i = 0; i < EYE_DIM; i++) mean[i] = enough ? mean[i] / n : 0;
  const centred = (v: Look) => unit(v.map((x, i) => x - mean[i]));
  const own = all.map((r) => r.own.map(centred));
  const learned = all.map((r) => r.learned.map(centred));
  return {
    size: rows.length,
    shapes: rows.map((r) => r.shape),
    longest: rows.map((r) => Math.max(0, ...r.size)),
    // One frame against every shape. Each entry of `ways` is one way of cutting the part out (as it is, on
    // white), holding its look both ways up: the better way up counts, and the ways of cutting are averaged.
    // What was learned puts a part first at once, but one wrong pick mustn't make the wrong part open by itself for
    // the whole team: it counts toward being sure (`sure`) only once it was picked a few times.
    compare: (ways: Look[][]): PartFrame => {
      const seen = ways.map((w) => w.map(centred));
      const like = new Float32Array(rows.length);
      const sure = new Float32Array(rows.length);
      rows.forEach((r, i) => {
        for (const way of seen) {
          let a = -1;
          let b = -1;
          for (const v of way) {
            for (const l of own[i]) a = Math.max(a, dot(l, v));
            for (const l of learned[i]) b = Math.max(b, dot(l, v));
          }
          like[i] += Math.max(a, b) / seen.length;
          sure[i] += (r.learned.length >= TRUSTED ? Math.max(a, b) : a) / seen.length;
        }
      });
      return { like, sure };
    },
  };
}
export type PartShelf = ReturnType<typeof partShelf>;

export const SIZE_WITHIN = 0.15; // a longest side typed by hand is off by no more than this
const MIN_SCORE = 0.3; // under it, it isn't one of these
// Surely it: alike enough, and this far ahead of the next. Strict, since a part whose shape nobody's browser has
// read yet looks like its nearest relative. The fewer shapes there are, the easier one of them stands out: on
// simulated photos of parts that weren't there, a lead of 0.08 opened a wrong one 9 times in 100 among 227 shapes
// and 28 among 5. This lead keeps it to about 5 whatever the robot's size (and a robot's only shape is never sure).
const SURE = 0.5;
const leadOf = (shapes: number) => 0.12 + 1 / shapes;
const NEAR = 0.16; // no further than this behind the best to be offered beside it
export const MAX_PARTS = 8;

// A robot's part or one of the shelf's items: likelier the first, when its best shape is about as like as the best
// picture. A photo is less like a drawing of the part than like a shop's picture of it, so the drawing is given a
// little (simulated: 57 of 60 made parts and 57 of 66 items come up on their own side).
export const madeLikelier = (shape: number | undefined, picture: number) => shape !== undefined && shape > picture - 0.1;

export type PartHit = { itemId: string | null; partIds: string[]; shape: string; score: number };
export type PartVerdict = { best: PartHit[]; sure: boolean }; // best first; `sure`: surely the first one
export type JudgeOptions = {
  robotId?: string | null; // only this robot's; null: every robot's
  first?: string | null; // of parts that fit as well, this robot's come first
  longest?: number | null; // mm, when it was measured
};

// The last frames together. Bought parts of one inventory item are one answer, wherever they're used; parts
// that share a shape can't be told apart, so they're all offered and none is sure.
export function judgeParts(shelf: PartShelf, parts: ScanPart[], frames: PartFrame[], o: JudgeOptions = {}): PartVerdict {
  if (!frames.length) return { best: [], sure: false };
  const at = new Map(shelf.shapes.map((s, i) => [s, i]));
  const mean = (of: "like" | "sure", i: number) => frames.reduce((s, f) => s + f[of][i], 0) / frames.length;
  const hits = new Map<string, PartHit & { surely: number }>();
  for (const p of parts) {
    if (o.robotId && p.robotId !== o.robotId) continue;
    const i = at.get(p.shape);
    if (i === undefined) continue;
    if (o.longest && Math.abs(shelf.longest[i] / o.longest - 1) > SIZE_WITHIN) continue;
    const s = mean("like", i);
    const surely = mean("sure", i);
    const key = p.itemId ?? p.id;
    const had = hits.get(key);
    if (!had) hits.set(key, { itemId: p.itemId, partIds: [p.id], shape: p.shape, score: s, surely });
    else {
      had.partIds.push(p.id);
      had.surely = Math.max(had.surely, surely);
      if (s > had.score) Object.assign(had, { shape: p.shape, score: s });
    }
  }
  const here = new Set(o.first ? parts.filter((p) => p.robotId === o.first).map((p) => p.id) : []);
  const mine = (h: PartHit) => (h.partIds.some((id) => here.has(id)) ? 0 : 1);
  const all = [...hits.values()].sort((a, b) => b.score - a.score || mine(a) - mine(b));
  if (!all.length || all[0].score < MIN_SCORE) return { best: [], sure: false };
  const next = Math.max(0, ...all.slice(1).map((h) => h.surely));
  return {
    best: all.filter((h) => h.score >= all[0].score - NEAR).slice(0, MAX_PARTS).map(({ itemId, partIds, shape, score }) => ({ itemId, partIds, shape, score })),
    sure: all[0].surely >= SURE && all[0].surely - next >= leadOf(all.length),
  };
}
