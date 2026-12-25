// A member's edits put onto the same part read again after it changed (Harel, 2026-12-24). A turned
// part's steps are numbered along it, so one more step moved every tolerance after it to the wrong
// diameter; a dimension drawn between two corners kept reading the old place. Each edit goes to the
// step, note, hole or corner it was made on; what can't be matched, or was typed for a size that has
// changed since, is listed in `edits.look` until someone confirms it. Nothing is dropped silently.
// Pure.

import type { DrawingEdits, DrawingRef } from "@/db/schema";
import { cross, type V3 } from "./brep";
import { DIM_LABELS } from "./checks";
import type { ExtraView } from "./extra";
import { applyEdits, dimLabel, fmt, layoutFor, measure, noteLabel, refToSheet } from "./layout";
import { goneId } from "./look";
import type { Part, Step, View } from "./read";
import type { Dim, Drawing, Note, Pt } from "./types";

type Read = { part: Part; extras?: ExtraView[] };
const ON = 0.05; // a point this near a corner or an edge is on it, mm
const KEYED = ["text", "moved", "arrows", "shift", "tips", "points", "tol", "after"] as const;
const LISTS = ["hidden", "qa", "qaOff"] as const;

// `same`: the same shape, only read by a newer reader.
export function carryEdits(from: Read, to: Read, edits: DrawingEdits, same = false): DrawingEdits {
  const [old, now] = [layoutFor(from.part, { name: "" }, edits, from.extras), layoutFor(to.part, { name: "" }, edits, to.extras)];
  const shown = applyEdits(old, edits);
  const points = viewMoves(old, now, viewsOf(from), viewsOf(to), same);
  const holes = holeMap(old, now, points);
  const holeOf = (r: DrawingRef) => (r.hole ? holes.get(holeKey(r.v, r.hole)) : undefined);
  // Whether a size reads differently now. The same shape read again may round the last digit otherwise.
  const differs = (a: string, b: string) => a !== b && !(same && Math.abs(parseFloat(a.replace("Ø", "")) - parseFloat(b.replace("Ø", ""))) < 0.05);
  const steps = stepMap(from.part, to.part);

  // Each automatic note and size of the old drawing, and the one it is on the new.
  const items = (d: Drawing) => new Map<string, Dim | Note>([...d.dims, ...d.notes].map((x) => [x.id, x]));
  const [was, is, seen] = [items(old), items(now), items(shown)];
  const taken = new Set([...was.keys()].filter((id) => is.has(id) && !stepOf(id)));
  const newId = (id: string): string | null => {
    const s = stepOf(id);
    if (s) {
      const m = steps.get(s.i);
      return m ? `dim:step-${s.which}:${m.i}` : null;
    }
    if (is.has(id)) return id;
    const n = was.get(id) as Note | undefined;
    if (!n || !("kind" in n)) return null;
    // A hole's note is named by its hole, or by its kind once it shares one with others: the same holes'
    // note, else the only new one saying the same.
    const at = new Set((n.points ?? []).map((p) => holeOf(p)?.id));
    const free = now.notes.filter((x) => x.kind === n.kind && !taken.has(x.id));
    const same = free.filter((x) => x.points?.some((p) => p.hole && at.has(p.hole)));
    const said = same.length ? same : free.filter((x) => core(x.text) === core(n.text));
    if (said.length !== 1) return null;
    taken.add(said[0].id);
    return said[0].id;
  };
  const marked = edits.look ?? [];
  const touched = new Set([...marked.map((x) => x.id), ...LISTS.flatMap((k) => edits[k] ?? []), ...KEYED.flatMap((k) => Object.keys(edits[k] ?? {}))].filter((id) => was.has(id)));
  const ids = new Map([...touched].map((id) => [id, newId(id)]));
  // Still waiting from the last change, under their names now.
  const look = new Map(marked.map((x) => [ids.has(x.id) ? (ids.get(x.id) ?? goneId(x.id)) : x.id, x.was]));
  const doubt = (id: string, was: string) => {
    if (!look.has(id)) look.set(id, was.slice(0, 500));
  };

  const next: DrawingEdits = { ...edits };
  for (const k of LISTS) if (edits[k]) next[k] = [...new Set(edits[k]!.flatMap((id) => (ids.has(id) ? (ids.get(id) ?? []) : [id])))];
  for (const k of KEYED) {
    const map = edits[k];
    if (!map) continue;
    const moved = Object.fromEntries(Object.entries(map).flatMap(([id, v]) => (ids.has(id) ? (ids.get(id) ? [[ids.get(id)!, v]] : []) : [[id, v]])));
    (next as Record<string, unknown>)[k] = moved;
  }
  for (const [id, there] of ids) {
    const typed = edits.text?.[id] != null;
    const meant = typed || !!edits.tol?.[id] || !!edits.after?.[id]?.trim() || !!edits.qa?.includes(id);
    const [a, b] = [was.get(id)!, there ? is.get(there) : undefined];
    const words = label(id, seen.get(id) ?? a);
    if (!there || !b) {
      if (meant) doubt(goneId(id), words);
    } else if ((meant && differs(a.text, b.text)) || (meant && stepOf(id) && !steps.get(stepOf(id)!.i)!.sure)) doubt(there, words);
  }

  // Arrows and points drawn on the part.
  const place = (r: DrawingRef): DrawingRef => {
    const h = holeOf(r);
    const view = points.get(r.v);
    return { ...r, v: h?.v ?? view?.key ?? r.v, p: h ? plus(r.p, h.by) : (view?.move(r.p) ?? r.p), ...(h ? { hole: h.id } : {}) };
  };
  // An arrow whose hole went or has another size: what its note says may not be true of it any more.
  const holeWas = (r: DrawingRef) => (r.hole ? (old.holes.find((h) => h.id === r.hole && h.view === r.v) ?? old.holes.find((h) => h.id === r.hole)) : undefined);
  const holeNow = (r: DrawingRef) => ((h) => h && now.holes.find((x) => x.id === h.id && x.view === h.v))(holeOf(r));
  const off = (r: DrawingRef) => {
    const [a, b] = [holeWas(r), holeNow(r)];
    return !!a && (!b || Math.abs(a.d - b.d) > (same ? 0.05 : 0.005));
  };
  const noted = (id: string) => ((n) => (n ? noteLabel(n as Note) : ""))(seen.get(id));
  if (next.tips) next.tips = Object.fromEntries(Object.entries(next.tips).map(([id, r]) => [id, place(r)]));
  if (next.points) next.points = Object.fromEntries(Object.entries(next.points).map(([id, l]) => [id, l.map(place)]));
  for (const [id, there] of ids) if (there && [...(edits.points?.[id] ?? []), ...(edits.tips?.[id] ? [edits.tips[id]] : [])].some(off)) doubt(there, noted(id));

  next.dims = edits.dims?.map((m) => {
    const before = [refToSheet(old, m.a), refToSheet(old, m.b)];
    const drawn = seen.get(m.id);
    const words = drawn ? dimLabel(drawn as Dim) : (m.text ?? "");
    const view = points.get(m.a.v);
    if (!before[0] || !before[1]) {
      if (!same) doubt(m.id, words); // on a view that can't be drawn as it was: nothing to compare with
      return m;
    }
    if (!view) {
      doubt(m.id, words);
      return m;
    }
    const ends = [m.a, m.b].map((r) => view.end(r, holes));
    const [a, b] = [ends[0].ref, ends[1].ref];
    if (a.v !== b.v) {
      // Its ends' views went different ways: nothing it could measure.
      doubt(m.id, words);
      return { ...m, a, b: { ...b, v: a.v } };
    }
    const after = [refToSheet(now, a), refToSheet(now, b)];
    const size = (d: Drawing, v: string, [p, q]: (Pt | null)[]) => (p && q ? fmt(measure(d, v, p, q, m.dir)) : "");
    if (ends.some((e) => !e.sure) || differs(size(old, m.a.v, before), size(now, a.v, after))) doubt(m.id, words);
    return { ...m, a, b };
  });

  next.added = edits.added?.map((n) => {
    if (!n.ref) return n;
    let ref = place(n.ref);
    const rest = edits.points?.[n.id] ?? [];
    const all = [n.ref, ...rest];
    const changed = all.filter(off);
    const lost = old.views.some((v) => v.key === n.ref!.v) && !now.views.some((v) => v.key === ref.v);
    const typed = !!n.text.trim() || !!edits.tol?.[n.id] || !!edits.after?.[n.id]?.trim();
    // A Ø left to read its hole says the new size by itself, when all its holes went the same way;
    // anything typed was about the old one.
    const sizes = new Set(all.flatMap((r) => (holeWas(r) ? [((h) => (h ? fmt(h.d) : "gone"))(holeNow(r))] : [])));
    if (lost || (changed.length && (typed || !n.dia || sizes.size > 1 || sizes.has("gone")))) doubt(n.id, noted(n.id) || n.text);
    // It counts its arrows by itself: only the holes that still have the size stay ("2× Ø6.5").
    if (n.dia && !n.text.trim() && changed.length && changed.length < all.length && rest.length) {
      const keep = all.filter((r) => !changed.includes(r)).map(place);
      const [was, is] = [refToSheet(now, ref), refToSheet(now, keep[0])];
      ref = keep[0];
      next.points = { ...next.points, [n.id]: keep.slice(1) };
      if (n.off && was && is) return { ...n, ref, off: [n.off[0] + was[0] - is[0], n.off[1] + was[1] - is[1]] as Pt };
    }
    return { ...n, ref };
  });

  next.look = [...look].map(([id, w]) => ({ id, was: w }));
  // What's gone from the drawing's own lists, but never a line still waiting to be confirmed.
  for (const k of ["dims", "added", "look"] as const) if (!next[k]?.length && !edits[k]) delete next[k];
  if (!next.look?.length) delete next.look;
  return next;
}

const stepOf = (id: string) => ((m) => (m ? { which: m[1] as "d" | "l", i: Number(m[2]) } : null))(/^dim:step-([dl]):(\d+)$/.exec(id));
const core = (s: string) => s.replace(/^\d+× /, "");
function label(id: string, x: Dim | Note): string {
  if ("kind" in x) return noteLabel(x);
  const s = stepOf(id);
  const name = s ? (s.which === "d" ? "Step Ø" : "Step length") : DIM_LABELS[id];
  return `${name ? `${name}: ` : ""}${dimLabel(x)}`;
}

// Which step each old step is now: the same diameter and length, then the same diameter, then the same
// length (and near where it was). `sure` false: its size changed, or others like it came or went.
function stepMap(a: Part, b: Part): Map<number, { i: number; sure: boolean }> {
  const list = (p: Part): Step[] => ("steps" in p && p.steps) || [];
  const [old, now] = [list(a), list(b)];
  const out = new Map<number, { i: number; sure: boolean }>();
  const free = new Set(now.keys());
  const end = (p: Part) => ("length" in p ? p.length : 0);
  const [la, lb] = [end(a), end(b)];
  // How far it is from its place, off whichever end moved less.
  const off = (s: Step, t: Step) => Math.min(Math.abs(s.from - t.from), Math.abs(la - s.to - (lb - t.to)));
  const d = (s: Step, t: Step) => Math.abs(s.d - t.d) < 0.01;
  const l = (s: Step, t: Step) => Math.abs(s.to - s.from - (t.to - t.from)) < 0.01;
  const pass = (same: (s: Step, t: Step) => boolean, exact: boolean) => {
    const pairs = old.flatMap((s, i) => (out.has(i) ? [] : [...free].filter((j) => same(s, now[j])).map((j) => ({ i, j, off: off(s, now[j]) })))).sort((x, y) => x.off - y.off || x.i - y.i);
    const alike = (list: Step[], s: Step) => list.filter((t) => d(s, t) && l(s, t)).length;
    for (const { i, j } of pairs) {
      if (out.has(i) || !free.has(j)) continue;
      out.set(i, { i: j, sure: exact && alike(old, old[i]) === alike(now, old[i]) });
      free.delete(j);
    }
  };
  pass((s, t) => d(s, t) && l(s, t), true);
  pass(d, false);
  // A turned-down diameter: only where it stood, or it's another step that happens to be as long.
  pass((s, t) => l(s, t) && off(s, t) < 0.05, false);
  return out;
}

// `key`: the view's own name on the new drawing.
type Move = { key: string; move: (p: Pt) => Pt; end: (r: DrawingRef, holes: HoleMap) => { ref: DrawingRef; sure: boolean } };
type HoleMap = Map<string, { id: string; v: string; by: Pt }>; // by its view and id: where it is now, and how far it went
const holeKey = (view: string, id: string) => `${view}|${id}`;
const plus = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
// Every view of a drawing with where it stands in the part, by its key.
function viewsOf({ part, extras }: Read): Map<string, View> {
  const own: [string, View][] =
    part.kind === "plate"
      ? [["front", part.front], ["side", part.side]]
      : part.kind === "square-tube"
        ? [...part.long.map((v, i): [string, View] => [`long${i}`, v]), ["end", part.end]]
        : part.kind === "block"
          ? [["front", part.front], ["side", part.side], ...(part.top ? [["top", part.top] as [string, View]] : [])]
          : [["side", part.side], ["end", part.end]];
  return new Map([...own, ...(extras ?? []).map((x): [string, View] => [x.key, x.view])]);
}

// What each view's points can be on, in the view's own mm.
function marks(d: Drawing, key: string) {
  const v = d.views.find((x) => x.key === key)!;
  const own = (q: Pt): Pt => [(q[0] - v.x) / v.s, v.h - (q[1] - v.y) / v.s];
  return {
    corners: d.snaps.filter((s) => s.view === key).map((s) => own(s.at)),
    edges: d.edges.filter((e) => e.view === key).map((e): [Pt, Pt] => [own(e.a), own(e.b)]),
    rims: d.holes.filter((h) => h.view === key).map((h) => ({ at: own(h.at), r: h.d / 2 })),
  };
}
type Marks = ReturnType<typeof marks>;
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const onCorner = (m: Marks, p: Pt) => m.corners.some((c) => dist(c, p) < ON);
const onEdge = (m: Marks, p: Pt) =>
  m.edges.some(([a, b]) => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const f = Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return dist(p, [a[0] + dx * f, a[1] + dy * f]) < ON;
  }) || m.rims.some((r) => Math.abs(dist(p, r.at) - r.r) < ON);

// Where each view's points went: the part may have grown at any side of it, or moved in its Part
// Studio, so the shift most of the view's corners agree on. A point not on anything there is tried
// against the other sides (the far corner of a plate that got wider).
function viewMoves(old: Drawing, now: Drawing, from: Map<string, View>, to: Map<string, View>, unchanged: boolean): Map<string, Move> {
  const out = new Map<string, Move>();
  const same = (x: V3, y: V3) => Math.hypot(...cross(x, y)) < 1e-3 && x[0] * y[0] + x[1] * y[1] + x[2] * y[2] > 0;
  const alike = (x?: View, y?: View) => !!x?.axes && !!y?.axes && same(x.axes.w, y.axes.w) && same(x.axes.h, y.axes.h);
  for (const v of old.views) {
    const a = from.get(v.key);
    // A tube's sides are numbered by how many holes each has: the one seen from the same way.
    const kin = (k: string) => k.replace(/\d+$/, "") === v.key.replace(/\d+$/, "");
    const long = v.key.startsWith("long");
    const w = (long && !alike(a, to.get(v.key)) ? now.views.find((x) => kin(x.key) && alike(a, to.get(x.key))) : undefined) ?? now.views.find((x) => x.key === v.key);
    if (!w) continue;
    const b = to.get(w.key);
    // Another side of the tube than it was drawn on.
    const turned = long && !!a?.axes && !!b?.axes && !same(a.axes.w, b.axes.w);
    const [m, n] = [marks(old, v.key), marks(now, w.key)];
    const [dw, dh] = [w.w - v.w, w.h - v.h];
    const stood: Pt[] = alike(a, b) ? [[a!.axes!.o[0] - b!.axes!.o[0], a!.axes!.o[1] - b!.axes!.o[1]]] : [];
    const ways: Pt[] = [[0, 0], ...stood, [dw, 0], [0, dh], [dw, dh], [dw / 2, dh / 2], [dw / 2, 0], [0, dh / 2]];
    const score = (s: Pt) => m.corners.filter((p) => onCorner(n, plus(p, s))).length;
    const order = ways.map((s, i) => ({ s, i, n: score(s) })).sort((x, y) => y.n - x.n || x.i - y.i).map((x) => x.s);
    const move = (p: Pt) => plus(p, order[0]);
    out.set(v.key, {
      key: w.key,
      move,
      end: (at, holes) => {
        const { hole, ...bare } = { ...at, v: w.key };
        if (hole) {
          const h = holes.get(holeKey(at.v, hole));
          // Only on its own view: a dimension never runs from one view to another.
          if (h && h.v === w.key) return { ref: { ...bare, p: plus(at.p, h.by), hole: h.id }, sure: !turned };
          return { ref: { ...bare, p: move(at.p) }, sure: false };
        }
        const r: DrawingRef = bare;
        if (turned) return { ref: { ...r, p: move(r.p) }, sure: false };
        const is = onCorner(m, r.p) ? onCorner : onEdge(m, r.p) ? onEdge : null;
        if (!is) return { ref: { ...r, p: move(r.p) }, sure: unchanged }; // it was on nothing before either
        if (is(n, move(r.p))) return { ref: { ...r, p: move(r.p) }, sure: true };
        const other = order.slice(1).find((s) => is(n, plus(r.p, s)));
        return { ref: { ...r, p: other ? plus(r.p, other) : move(r.p) }, sure: false };
      },
    });
  }
  return out;
}

// Which hole each old hole (or round outline) is now: Onshape's own name for it while it keeps it, else
// the one of the same size standing in the same place.
function holeMap(old: Drawing, now: Drawing, moves: Map<string, Move>): HoleMap {
  const out: HoleMap = new Map();
  const at = (d: Drawing, h: Drawing["holes"][number]): Pt => {
    const v = d.views.find((x) => x.key === h.view)!;
    return [(h.at[0] - v.x) / v.s, v.h - (h.at[1] - v.y) / v.s];
  };
  for (const h of old.holes) {
    const key = moves.get(h.view)?.key ?? h.view;
    const moved = moves.get(h.view)?.move(at(old, h));
    const twin =
      now.holes.find((x) => x.id === h.id && x.view === key) ??
      (moved && now.holes.find((x) => x.view === key && Math.abs(x.d - h.d) < 0.01 && dist(at(now, x), moved) < ON)) ??
      now.holes.find((x) => x.id === h.id); // drawn on another view now
    const k = holeKey(h.view, h.id);
    if (twin && !out.has(k)) out.set(k, { id: twin.id, v: twin.view, by: [at(now, twin)[0] - at(old, h)[0], at(now, twin)[1] - at(old, h)[1]] });
  }
  return out;
}
