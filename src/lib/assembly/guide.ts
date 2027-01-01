// What a step shows its builders (plan/assembly-steps.md, Harel 2026-12-25): a few pictures, each one
// view with one short sentence, parts that slide in the way they really go together, labels, a cut or
// see-through parts; the tools, one line to check, and a right / wrong picture of a part that is easy
// to flip. Kept in assembly_steps.guide. Pure: read on the server (saving) and in the browser (the
// page, the editor), so the stills and the live 3D agree on where a label or an arrow goes.
import type { StepCamera } from "@/db/schema";
import type { ViewerModel } from "@/components/viewer/types";
import { covers } from "./copies";

export type V3 = [number, number, number];
export type Words = { en: string; he: string }; // the step's text in both languages; a missing one falls back to the other
export type CutAxis = "x" | "y" | "z";
export type ShotCut = { axis: CutAxis; at: number; flip: boolean }; // mm along Onshape's axis; the side past `at` is taken off (flip: the other side)
// Parts that slide in: from each point of `path` in turn (mm from their place in the CAD) to their place.
// `start` / `end`: when in the picture's movement, 0..1. `at`: their middles, for the arrows on a still.
export type ShotMove = { items: string[]; path: V3[]; start: number; end: number; at: V3[] };
export type ShotLabel = { item: string; at: V3; d: [number, number]; text: Words }; // `at`: on the part, mm, at its place in the CAD; `d`: the tag from there, in px of a 340 px high view
export type StepShot = {
  id: string;
  text: Words;
  camera: StepCamera | null;
  moves: ShotMove[];
  cut: ShotCut | null;
  clear: string[]; // see-through
  hidden: string[]; // left out of this picture
  labels: ShotLabel[];
  imageKey: string | null; // a still, drawn when it was saved (R2), without its labels and arrows
  turn?: boolean; // the build is turned over before this picture: the film swings round to it, slowly, and says so
  look?: number; // the look its still was drawn in (LOOK); an older one is drawn again
  sig?: string; // what the still shows (stillSig); drawn again once the picture shows something else
  imageUrl?: string | null; // added when the page loads it
};
// The same part right and turned over, half a turn about one of its own ways through its middle.
export type StepFlip = { item: string; axis: CutAxis; camera: StepCamera | null; cut: ShotCut | null; ok: Words; bad: Words; okKey: string | null; badKey: string | null; look?: number; sig?: string; okUrl?: string | null; badUrl?: string | null };
// `copied`: a draft copied from the pair's other robot (copyGuide.ts), and the parts that aren't the same here.
// Saving the step in the editor drops it (cleanGuide): somebody looked.
// `warn`: what goes wrong here if you don't know (Watch out, red); `why`: why this step comes now, one line
// (Harel, 2026-12-29: "clear, important notes and explanations"). Left out by guides written before them.
export type StepGuide = { titleHe: string; shots: StepShot[]; tools: string[]; check: Words; flip: StepFlip | null; copied?: { robot: string; parts: string[] }; warn?: Words; why?: Words };

export const ALL_NEW = "*"; // a move's item: every part this step adds
export const SHOT_ASPECT = 1.6; // a picture's width over its height
export const LOOK = 2; // the dark bench (2026-12-26); the stills before it were on white
export const MAX_SHOTS = 12;
export const MAX_SENTENCE = 300;
export const MAX_WHY = 160;
const STILL = /^assembly-stills\/[0-9a-f-]{36}\.jpg$/;

export const noWords = (): Words => ({ en: "", he: "" });
export const say = (w: Words | null | undefined, lang: "en" | "he") => (w ? w[lang] || w.en || w.he : "");
export const emptyGuide = (): StepGuide => ({ titleHe: "", shots: [], tools: [], check: noWords(), flip: null });
export const newShot = (camera: StepCamera | null): StepShot => ({ id: crypto.randomUUID(), text: noWords(), camera, moves: [], cut: null, clear: [], hidden: [], labels: [], imageKey: null });

// ---------- Reading what a browser sent ----------

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e6;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const words = (v: unknown, max: number): Words => ({ en: text(obj(v).en, max), he: text(obj(v).he, max) });
const vec = (v: unknown): V3 | null => (Array.isArray(v) && v.length === 3 && v.every(num) ? (v as V3) : null);
const items = (v: unknown, max = 500) => [...new Set(list(v, max).filter((x): x is string => typeof x === "string" && x.length > 0 && x.length < 300))];
const unit = (v: unknown, or: number) => (num(v) ? Math.min(1, Math.max(0, v)) : or);
const still = (v: unknown) => (typeof v === "string" && STILL.test(v) ? v : null);
const sigOf = (v: unknown) => (typeof v === "string" && /^[0-9a-z]{1,30}$/.test(v) ? { sig: v } : {});
const axis = (v: unknown): CutAxis | null => (v === "x" || v === "y" || v === "z" ? v : null);

// A job's name (assembly_steps.job): steps with the same English one are one job. One written in Hebrew only is both.
export const MAX_JOB = 60;
export function cleanJob(v: unknown): Words | null {
  const w = words(v, MAX_JOB);
  const [en, he] = [w.en.trim(), w.he.trim()];
  return en || he ? { en: en || he, he } : null;
}

export function cleanCamera(c: unknown): StepCamera | null {
  const { target, dir, half, projection } = obj(c);
  if (!vec(target) || !vec(dir) || !num(half) || half <= 0 || (projection !== "ortho" && projection !== "perspective")) return null;
  return { target: target as V3, dir: dir as V3, half, projection };
}
function cleanCut(v: unknown): ShotCut | null {
  const { axis: a, at, flip } = obj(v);
  const ax = axis(a);
  return ax && num(at) ? { axis: ax, at, flip: !!flip } : null;
}

// The guide as it is kept: anything that isn't one is left out, never refused (a half-written step
// must still save). Null when there is nothing in it.
export function cleanGuide(v: unknown): StepGuide | null {
  if (!v || typeof v !== "object") return null;
  const g = obj(v);
  const shots = list(g.shots, MAX_SHOTS).map((raw): StepShot => {
    const s = obj(raw);
    return {
      id: text(s.id, 60) || crypto.randomUUID(),
      text: words(s.text, MAX_SENTENCE),
      camera: cleanCamera(s.camera),
      moves: list(s.moves, 30).flatMap((m): ShotMove[] => {
        const { items: i, path, start, end, at } = obj(m);
        const its = items(i);
        const p = list(path, 8).flatMap((x) => (vec(x) ? [vec(x)!] : []));
        return its.length && p.length ? [{ items: its, path: p, start: unit(start, 0), end: unit(end, 1), at: list(at, 3).flatMap((x) => (vec(x) ? [vec(x)!] : [])) }] : [];
      }),
      cut: cleanCut(s.cut),
      clear: items(s.clear),
      hidden: items(s.hidden),
      labels: list(s.labels, 20).flatMap((l): ShotLabel[] => {
        const { item, at, d, text: t } = obj(l);
        const w = words(t, 80);
        return typeof item === "string" && item.length < 300 && vec(at) && (w.en || w.he) ? [{ item, at: vec(at)!, d: Array.isArray(d) && num(d[0]) && num(d[1]) ? [d[0], d[1]] : [30, -60], text: w }] : [];
      }),
      imageKey: still(s.imageKey),
      ...(s.turn === true && { turn: true }),
      ...(num(s.look) && { look: s.look }),
      ...sigOf(s.sig),
    };
  });
  const f = obj(g.flip);
  const ax = axis(f.axis);
  const flip: StepFlip | null =
    typeof f.item === "string" && f.item && f.item.length < 300 && ax
      ? { item: f.item, axis: ax, camera: cleanCamera(f.camera), cut: cleanCut(f.cut), ok: words(f.ok, 120), bad: words(f.bad, 120), okKey: still(f.okKey), badKey: still(f.badKey), ...(num(f.look) && { look: f.look }), ...sigOf(f.sig) }
      : null;
  const out: StepGuide = { titleHe: text(g.titleHe, 200), shots, tools: [...new Set(list(g.tools, 20).map((t) => text(t, 60)).filter(Boolean))], check: words(g.check, MAX_SENTENCE), flip };
  const warn = words(g.warn, MAX_SENTENCE);
  const why = words(g.why, MAX_WHY);
  if (warn.en || warn.he) out.warn = warn;
  if (why.en || why.he) out.why = why;
  return out.titleHe || shots.length || out.tools.length || out.check.en || out.check.he || flip || out.warn || out.why ? out : null;
}

// Every still a step holds in R2, those of its pictures waiting for CAD too.
export function stillKeys(s: { imageKey: string | null; guide: StepGuide | null; nextGuide?: StepGuide | null }): string[] {
  const of = (g: StepGuide | null | undefined) => [...(g?.shots.map((x) => x.imageKey) ?? []), g?.flip?.okKey, g?.flip?.badKey];
  return [...new Set([s.imageKey, ...of(s.guide), ...of(s.nextGuide)].filter((k): k is string => !!k))];
}

// The pictures a step shows. One written before pictures has its one view, with nothing said in it.
export const shotsOf = (s: { id: string; camera: StepCamera | null; imageKey: string | null; imageUrl?: string | null; guide?: StepGuide | null }): StepShot[] =>
  s.guide?.shots.length ? s.guide.shots : [{ ...newShot(s.camera), id: s.id, imageKey: s.imageKey, imageUrl: s.imageUrl }];

// ---------- What one picture draws ----------

// Ready for the viewer (components/viewer/shots.ts): every list names the copies drawn ("<key>#<copy>").
export type Scene = {
  id: string; // the picture: a new one moves the camera and starts the movement again
  camera: StepCamera | null; // null: framed on what's shown
  hidden: string[];
  clear: string[];
  plain?: string[]; // parts of this step that aren't going in in this picture: in their own colours
  cut: ShotCut | null;
  moves: { keys: string[]; path: V3[]; start: number; end: number; at: V3[] }[];
  labels: { key: string; at: V3; d: [number, number]; text: string; n: number }[]; // n: its place in the picture's own list
  turned?: { key: string; axis: CutAxis } | null; // the wrong picture: this part half a turn round
  turn?: boolean; // the build was turned over for this picture (StepShot.turn)
};

const anyCovers = (its: readonly string[], copy: string) => its.some((i) => covers(i, copy));

const GOES_IN = 3; // mm

// `copies`: every copy the 3D holds. `before` / `own`: the items of the earlier steps and of this one.
// A part of this step that slides in in a later picture isn't there yet in the ones before it.
export function sceneOf(copies: readonly string[], before: readonly string[], own: readonly string[], shots: readonly StepShot[], at: number, lang: "en" | "he"): Scene {
  const shot = shots[at];
  const mine = copies.filter((c) => anyCovers(own, c));
  const isMine = new Set(mine);
  const moveKeys = (m: ShotMove) => (m.items.includes(ALL_NEW) ? mine : copies.filter((c) => anyCovers(m.items, c)));
  const later = new Set<string>();
  shots.forEach((s, j) => j > at && s.moves.forEach((m) => moveKeys(m).forEach((k) => isMine.has(k) && later.add(k))));
  shots.forEach((s, j) => j <= at && s.moves.forEach((m) => moveKeys(m).forEach((k) => later.delete(k))));
  const shown = new Set(copies.filter((c) => (isMine.has(c) || anyCovers(before, c)) && !later.has(c) && !anyCovers(shot.hidden, c)));
  // A part laid on the bench is given a movement of a millimetre: it's there already, not going in.
  const going = new Set(shot.moves.filter((m) => m.path.some((p) => Math.hypot(...p) >= GOES_IN)).flatMap(moveKeys));
  return {
    id: shot.id,
    ...(shot.turn && { turn: true }),
    plain: going.size ? mine.filter((c) => !going.has(c)) : [],
    camera: shot.camera,
    hidden: copies.filter((c) => !shown.has(c)),
    clear: copies.filter((c) => shown.has(c) && anyCovers(shot.clear, c)),
    cut: shot.cut,
    moves: shot.moves.map((m) => ({ keys: moveKeys(m).filter((k) => shown.has(k)), path: m.path, start: m.start, end: m.end, at: m.at })).filter((m) => m.keys.length),
    labels: shot.labels.flatMap((l, n) => {
      const key = copies.find((c) => shown.has(c) && covers(l.item, c));
      const t = say(l.text, lang);
      return key && t ? [{ key, at: l.at, d: l.d, text: t, n }] : [];
    }),
  };
}

export function flipScene(copies: readonly string[], before: readonly string[], own: readonly string[], f: StepFlip, wrong: boolean): Scene {
  const key = copies.find((c) => covers(f.item, c));
  // Only the part this is about is orange, or the two pictures look the same.
  const plain = key ? copies.filter((c) => c !== key && anyCovers(own, c)) : [];
  return { id: `flip:${wrong}`, plain, camera: f.camera, hidden: copies.filter((c) => !anyCovers(own, c) && !anyCovers(before, c)), clear: [], cut: f.cut, moves: [], labels: [], turned: wrong && key ? { key, axis: f.axis } : null };
}

// What a still shows, as a short word: a picture draws the steps before it too, so moving a step or a
// new BOM version changes it without anyone saving it. Only what is drawn: labels and arrows go on top
// later, and the parts left out (which differ from view to view) don't count.
export function stillSig(model: ViewerModel, s: Scene, colors: ReadonlyMap<string, string>): string {
  const hidden = new Set(s.hidden);
  const clear = new Set(s.clear);
  const plain = new Set(s.plain);
  const r = (n: number) => Math.round(n * 1e4) / 1e4 || 0;
  const drawn = model.placements.flatMap((p) =>
    hidden.has(p.k) ? [] : [[p.k, model.keys?.[p.s] ?? model.studios[p.s]?.split("?")[0] ?? "", p.m ?? "", p.t.map(r).join(), colors.get(p.k) || "", clear.has(p.k), plain.has(p.k)].join("|")],
  );
  const c = s.camera;
  const rest = [c && [...c.target.map(r), ...c.dir.map(r), r(c.half), c.projection], s.cut && [s.cut.axis, r(s.cut.at), s.cut.flip], s.moves.map((m) => [[...m.keys].sort(), m.path.map((p) => p.map(r))]), s.turned && [s.turned.key, s.turned.axis]];
  return short(`${drawn.sort().join("\n")}\n${JSON.stringify(rest)}`);
}
// Two 32-bit FNV-1a sums: enough to tell two pictures of one step apart, or a page from a newer one (live.ts).
export function short(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x9dc5811c;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ text.charCodeAt(text.length - 1 - i), 0x01000193);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

// ---------- The movement ----------

// A still shows the parts on their way in, so one picture tells the movement.
export type Time = number | "still";
const STILL_AT = 0.36;
const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// How far a move's parts are from their place (mm) at time t: 0 at the start of its path, 1 in place.
export function offsetAt(m: { path: V3[]; start: number; end: number }, t: Time): V3 {
  const pts = [...m.path, [0, 0, 0] as V3];
  const f = (t === "still" ? STILL_AT : ease((t - m.start) / Math.max(1e-6, m.end - m.start))) * (pts.length - 1);
  const k = Math.min(Math.floor(f), pts.length - 2);
  return pts[k].map((a, i) => a + (pts[k + 1][i] - a) * (f - k)) as V3;
}
const landed = (m: { start: number; end: number }, t: Time) => t !== "still" && (t >= m.end || t >= 0.98);

// Several moves of one picture play one after the other, unless they were given their own times.
export const inTurn = (moves: ShotMove[]): ShotMove[] => moves.map((m, i) => ({ ...m, start: i / moves.length, end: (i + 1) / moves.length }));

// What is there while one of a picture's movements plays: all it shows but the parts moving then and the
// ones that go in after it.
export function thereFor(s: Scene, copies: readonly string[], move: number): string[] {
  const off = new Set([...s.hidden, ...s.moves.flatMap((m, i) => (i === move || m.start >= s.moves[move].start ? m.keys : []))]);
  return copies.filter((c) => !off.has(c));
}

// ---------- Labels and arrows over the picture ----------

export type Project = (p: V3) => [number, number] | null; // mm in the model → px in the view

// A picture's camera as plain maths, for a still: where a point of the model lands on it.
export function projector(cam: StepCamera, w: number, h: number): Project {
  const norm = (v: V3): V3 => {
    const l = Math.hypot(...v) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  let back = norm(cam.dir);
  if (1 - Math.abs(back[1]) < 1e-6) back = norm([0, Math.sign(back[1]), 1e-3]);
  const right = norm(cross([0, 1, 0], back));
  const up = cross(back, right);
  const far = cam.half / Math.tan((20 * Math.PI) / 180); // the viewer's 40° lens (stage.ts)
  const px = h / 2 / (cam.half * cover(w, h));
  return ([x, y, z]) => {
    // Onshape's Z is up; the scene's Y is (stage.ts turns the model).
    const p: V3 = [x / 1000 - cam.target[0], z / 1000 - cam.target[1], -y / 1000 - cam.target[2]];
    const depth = far - dot(p, back);
    if (cam.projection === "perspective" && depth <= 0.01) return null;
    const k = cam.projection === "perspective" ? far / depth : 1;
    return [w / 2 + dot(p, right) * k * px, h / 2 - dot(p, up) * k * px];
  };
}

// The camera is kept for a picture SHOT_ASPECT wide; a view of another shape shows more around it.
export const cover = (w: number, h: number) => (w && h ? h / Math.min(h, w / SHOT_ASPECT) : 1);

export type Marks = {
  arrows: { points: [number, number][] }[];
  labels: { n: number; text: string; x: number; y: number; bx: number; by: number; bw: number; bh: number }[];
};

export function marksOf(s: Scene, t: Time, project: Project, w: number, h: number, size: number, measure: (text: string) => number): Marks {
  const arrows: Marks["arrows"] = [];
  for (const m of s.moves) {
    if (landed(m, t)) continue;
    const now = offsetAt(m, t);
    const pts = [...m.path, [0, 0, 0] as V3];
    const f = (t === "still" ? STILL_AT : ease((t - m.start) / Math.max(1e-6, m.end - m.start))) * (pts.length - 1);
    const rest = pts.slice(Math.floor(f) + 1);
    for (const c of m.at.slice(0, 3)) {
      const line = [now, ...rest].map((o) => project([c[0] + o[0], c[1] + o[1], c[2] + o[2]]));
      if (line.some((p) => !p)) continue;
      const points = line as [number, number][];
      const [a, b] = points.slice(-2);
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= 16) arrows.push({ points });
    }
  }
  const labels: Marks["labels"] = [];
  const bh = size + 14;
  const k = Math.min(1, h / 340);
  for (const l of s.labels) {
    const m = s.moves.find((x) => x.keys.includes(l.key));
    const o = m ? offsetAt(m, t) : [0, 0, 0];
    const p = project([l.at[0] + o[0], l.at[1] + o[1], l.at[2] + o[2]]);
    if (!p) continue;
    const bw = measure(l.text) + 20;
    const bx = Math.max(6, Math.min(w - bw - 6, p[0] + l.d[0] * k - bw / 2));
    let by = Math.max(6, Math.min(h - bh - 6, p[1] + l.d[1] * k - bh / 2));
    // Two tags on top of each other: the later one goes under.
    for (const q of labels) if (bx < q.bx + q.bw && bx + bw > q.bx && by < q.by + bh && by + bh > q.by) by = q.by + bh + 6;
    labels.push({ n: l.n, text: l.text, x: p[0], y: p[1], bx, by, bw, bh });
  }
  return { arrows, labels };
}
