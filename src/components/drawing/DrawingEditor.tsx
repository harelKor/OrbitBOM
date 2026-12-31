"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DEFAULT_FIT, FITS, SCREWS, type Fit } from "@/config/drawings";
import type { DrawingEdits, DrawingRef } from "@/db/schema";
import { downloadDrawing, fetchDrawing, type DrawingResponse, type FitPart } from "@/lib/drawing/download";
import { applyEdits, dimFrame, dimHit, dimLabel, dimLine, dimOff, dimRect, fmt, linkNotes, measure, noteBox, noteLabel, overallDrawn, layoutFor, refToSheet, sheetToRef, tolParts, tolWidth, turnDim, turnViews, viewCorners, viewXf, withPlace } from "@/lib/drawing/layout";
import { dimension, drawingSvg, note as noteSvg } from "@/lib/drawing/svg";
import type { Dim, DimDir, Drawing, Note, PlacedView, Pt, Ref, Tol } from "@/lib/drawing/types";
import { Icon } from "@/components/ui/Icon";
import { ZoomStage } from "./ZoomStage";
import { AddViewWindow, type SectionCut } from "./AddViewWindow";
import { drawPicture } from "./picture";
import type { ViewerModel } from "@/components/dashboard/ModelCanvas";
import type { Body, V3 } from "@/lib/drawing/brep";
import { unpackBody } from "@/lib/drawing/bodyPack";
import { extraView, type Extra, type ExtraView } from "@/lib/drawing/extra";
import { outlineView, sectionRight, sectionView } from "@/lib/drawing/section";
import { decodeMeshes, type Mesh } from "@/lib/model/mesh";
import { FitPicker, linkTargets, useFitItems, useOpenFitLink, type FitTarget } from "./fit";
import { Notice } from "@/components/ui/Notice";
import { askConfirm } from "@/components/ui/useConfirm";
import { confirmLook, isGone, settled } from "@/lib/drawing/look";
import { DIM_LABELS, drawingChecks, drawingKind, LOOK, qaMarks, toggleQaMark } from "@/lib/drawing/checks";
import { DrawingChecklist } from "./DrawingChecklist";
import { notSavedMessage } from "@/lib/safeAction";
import { useHelpTopic } from "@/components/tutorials/helpTopic";

type Hole = Drawing["holes"][number];
type Snap = { at: Pt; view: string };
type Edge = Drawing["edges"][number];
// A view is picked by its key, like a picture in Google Docs: moved, resized from a corner, turned.
type Item = { id: string; type: "note" | "dim" | "view" };
type Part = "text" | "arrow" | "line" | "move" | "scale" | "rotate";
// What a click on the sheet does next. The Dimension / Note tool (one tool, Harel 2026-12-17)
// starts at dim1. Dimensions, like Onshape's: two points (corners, line ends, hole centres), or a
// straight edge and then a parallel edge (the distance between them), a point (its distance to
// the edge) or empty paper (a note with its arrow on the edge where it was picked, Harel
// 2026-12-19; Shift: the edge's length); then where the dimension line goes, which also picks
// horizontal or vertical. Slanted ones are aligned. A hole's edge gives its Ø (`text` with
// `dia`: where its text goes). Inside a hole: a note with its arrow at the hole's centre (`text`),
// as a point followed by empty paper is (Harel, 2026-12-23); empty paper: a note right there. Each
// opens the popup (Pop) over the point pressed. `arrowFor`: the popup's Add arrow, each press
// pointing the note at one more place, or taking off the arrow already there, until Done.
type Mode =
  | { kind: "idle" }
  | { kind: "arrowFor"; id: string; back: "idle" | "dim1" }
  | { kind: "text"; leader?: Pt; hole?: Hole; preset?: { dia?: boolean } }
  | { kind: "dim1" }
  | { kind: "dim2"; a: Snap }
  | { kind: "dimEdge"; edge: Edge; pick: Pt }
  | { kind: "dimPlace"; a: Snap; b: Snap; dir?: DimDir };
// A note or dimension being dragged: a note's text, its arrow tip, or a dimension's line. `off`
// is where it was grabbed, from its anchor. `before`: the edits when the press started (one undo step).
// Resizing a view keeps its far corner `o` still; `diag` is the corner grabbed, from o, at scale `s`.
type Drag = { item: Item; part: Part; off: Pt; pointer: number; moved: boolean; before: DrawingEdits; tip?: number; scale?: { o: Pt; diag: Pt; s: number } };
// `tip`: which of a note's arrows.
type Hit = Item & { part: Part; corner?: number; tip?: number };

// Sheet mm around a view's corner or turn handle that grabs it: more on a phone, where the whole
// sheet is a few hundred pixels wide.
const HANDLE = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches ? 7 : 2.6;
// How near an edge a press for a note's arrow takes it, and how near an arrow's tip takes that
// arrow off.
const EDGE_REACH = HANDLE > 3 ? 2.5 : 1.5;
const TIP_REACH = HANDLE > 3 ? 2.5 : 1.5;
// The turn handle: on a short stick above the middle of the view's top edge, as in Google Docs.
const knob = (v: PlacedView): { from: Pt; at: Pt } => {
  const xf = viewXf(v);
  const mid = v.x + (v.w * v.s) / 2;
  return { from: xf.fwd([mid, v.y]), at: xf.fwd([mid, v.y - 8]) };
};
// Free turning snaps to the quarter turns within 5°; Shift snaps every 15° (Harel, 2026-11-21).
function snapTurn(deg: number, fine: boolean) {
  const d = ((deg % 360) + 360) % 360;
  if (fine) return (Math.round(d / 15) * 15) % 360;
  const q = Math.round(d / 90) * 90;
  return Math.abs(d - q) <= 5 ? q % 360 : Math.round(d * 10) / 10;
}

// The Dimension / Note popup, over the point pressed (dialog px): the dimension or note it edits,
// the edits before it opened (closing it is one undo step) and whether it was just made (a new
// note left empty goes again).
type Pop = { id: string; type: "dim" | "note"; x: number; y: number; before: DrawingEdits; fresh: boolean };
type Added = NonNullable<DrawingEdits["added"]>[number];
// The fit a note's words name ("light press fit for …"); the longest first, so "precise slip"
// isn't read as "slip".
const FITS_LONGEST = [...FITS].sort((a, b) => b.length - a.length);
const fitOfWords = (words: string): Fit | null => FITS_LONGEST.find((f) => words.includes(`${f} fit for`)) ?? null;
const TOL_STEP = 0.05;
const round3 = (x: number) => Math.round(x * 1000) / 1000; // a fit's tolerance is in microns

// The point on a hole's edge facing `toward`.
const onEdge = (hole: Hole, toward: Pt): Pt => {
  const [dx, dy] = [toward[0] - hole.at[0], toward[1] - hole.at[1]];
  const l = Math.hypot(dx, dy) || 1;
  return [hole.at[0] + (dx / l) * hole.r, hole.at[1] + (dy / l) * hole.r];
};
// A record without one key.
const without = <T,>(m: Record<string, T> | undefined, id: string): Record<string, T> => Object.fromEntries(Object.entries(m ?? {}).filter(([k]) => k !== id));
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const minus = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const plus = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
// Every arrow of a note.
const tipsOf = (n: Note): Pt[] => (n.leader ? [n.leader, ...(n.more ?? [])] : []);
// A sheet point as a place on the part, on the first view when it's near none.
const refAt = (d: Drawing, p: Pt): Ref | null => sheetToRef(d, p) ?? (d.views[0] ? sheetToRef(d, p, { view: d.views[0].key }) : null);
function segDist(p: Pt, a: Pt, b: Pt) {
  const [dx, dy] = minus(b, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return dist(p, [a[0] + t * dx, a[1] + t * dy]);
}

const axisAligned = (a: Pt, b: Pt) => Math.abs(b[0] - a[0]) < 0.05 || Math.abs(b[1] - a[1]) < 0.05;
// The point of the line through a and b nearest p, and whether it lies between a and b.
function project(p: Pt, a: Pt, b: Pt): { at: Pt; inside: boolean } {
  const [dx, dy] = minus(b, a);
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1);
  return { at: [a[0] + t * dx, a[1] + t * dy], inside: t >= 0 && t <= 1 };
}
const sameEdge = (e: Edge, f: Edge) => dist(e.a, f.a) + dist(e.b, f.b) < 0.01 || dist(e.a, f.b) + dist(e.b, f.a) < 0.01;
// Parallel and apart (not two pieces of one straight line).
function parallelEdges(e: Edge, f: Edge) {
  const [u, v] = [minus(e.b, e.a), minus(f.b, f.a)];
  const cross = (u[0] * v[1] - u[1] * v[0]) / ((Math.hypot(...u) || 1) * (Math.hypot(...v) || 1));
  return Math.abs(cross) < 0.01 && dist(project(f.a, e.a, e.b).at, f.a) > 0.05;
}
// The two points a distance between parallel edges runs between: across from the middle of
// the second edge, moved onto the middle of the first when that falls outside it.
function acrossEdges(e: Edge, f: Edge): [Pt, Pt] {
  const mid: Pt = [(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2];
  const onE = project(mid, e.a, e.b);
  const a: Pt = onE.inside ? onE.at : [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2];
  return [a, project(a, f.a, f.b).at];
}

// Horizontal or vertical, from where the pointer is, as Onshape does: above or below the two
// points → horizontal; left or right of them → vertical. Points in line allow only one.
function chooseDir(a: Pt, b: Pt, p: Pt): "h" | "v" {
  if (Math.abs(b[0] - a[0]) < 0.05) return "v";
  if (Math.abs(b[1] - a[1]) < 0.05) return "h";
  const outX = Math.max(Math.min(a[0], b[0]) - p[0], 0, p[0] - Math.max(a[0], b[0]));
  const outY = Math.max(Math.min(a[1], b[1]) - p[1], 0, p[1] - Math.max(a[1], b[1]));
  return outY >= outX ? "h" : "v";
}

const HINTS: Record<Mode["kind"], string | null> = {
  idle: null,
  arrowFor: "Click each edge, hole or place the note should point at (click an arrow's tip to take it off)",
  text: "Click where the text goes (after a circle: another circle, a point or a line for the distance from its centre)",
  dim1: "Click a corner, a line end, a hole centre or an edge to dimension it (a hole's edge: its Ø), inside a hole or on empty paper for a note",
  dim2: "Click the second point or a line, or empty paper for a note pointing at the first",
  dimEdge: "Click a parallel line (distance between them), a point (distance to the line), or empty paper for a note pointing at it (Shift: the line's length)",
  dimPlace: "Click where the dimension goes (above / below: horizontal, beside: vertical)",
};

const VIEW_LABELS: Record<string, string> = { front: "Front", side: "Side", end: "End", long: "Long side" };
const NOTE_LABELS: Record<Note["kind"], string> = { tap: "Tap", fit: "Fit", bore: "Bore", tool: "Max tool", size: "Size", dia: "Diameter", section: "Section view", custom: "Note" };

// A note's text box on the sheet; the tool note is drawn bigger (svg.ts).
function textRect(n: Note) {
  const { rect } = noteBox(n.text, n.at, undefined, tolWidth(n.tol));
  if (n.kind !== "tool" || n.leader) return rect;
  const k = 5 / 3.5;
  return { x0: rect.x0, y0: n.at[1] - 5, x1: rect.x0 + (rect.x1 - rect.x0) * k, y1: rect.y1 };
}
// A dimension's text and line together.
function dimBox(d: Dim) {
  const [a, b] = [dimRect(d), dimLine(d)];
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}
const inside = (p: Pt, r: { x0: number; y0: number; x1: number; y1: number }, pad = 1) => p[0] >= r.x0 - pad && p[0] <= r.x1 + pad && p[1] >= r.y0 - pad && p[1] <= r.y1 + pad;

// Undo / redo over the edits. `record: false` changes without a step (a drag in progress).
function useHistory() {
  const [edits, setEdits] = useState<DrawingEdits>({});
  const [past, setPast] = useState<DrawingEdits[]>([]);
  const [future, setFuture] = useState<DrawingEdits[]>([]);
  const [dirty, setDirty] = useState(false);
  const change = useCallback(
    (next: DrawingEdits, { record = true, from }: { record?: boolean; from?: DrawingEdits } = {}) => {
      if (record) {
        setPast((p) => [...p.slice(-99), from ?? edits]);
        setFuture([]);
      }
      // What they just changed they have looked at (`edits.look`).
      setEdits(settled(from ?? edits, next));
      setDirty(true);
    },
    [edits],
  );
  const undo = () => {
    if (!past.length) return;
    setFuture((f) => [edits, ...f]);
    setEdits(past[past.length - 1]);
    setPast((p) => p.slice(0, -1));
    setDirty(true);
  };
  const redo = () => {
    if (!future.length) return;
    setPast((p) => [...p, edits]);
    setEdits(future[0]);
    setFuture((f) => f.slice(1));
    setDirty(true);
  };
  const reset = (e: DrawingEdits) => {
    setEdits(e);
    setPast([]);
    setFuture([]);
    setDirty(false);
  };
  return { edits, change, undo, redo, reset, canUndo: past.length > 0, canRedo: future.length > 0, dirty, setDirty };
}

async function fetchBody(partId: string): Promise<Body> {
  const res = await fetch(`/api/parts/${partId}/drawing/body`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "Couldn't load the part's geometry.");
  return unpackBody(body);
}
async function fetchModel(partId: string): Promise<ViewerModel> {
  const res = await fetch(`/api/parts/${partId}/model`, { method: "POST" });
  const body = (await res.json().catch(() => ({}))) as { model?: ViewerModel; error?: string };
  if (!body.model) throw new Error(body.error ?? `The 3D view failed (${res.status}).`);
  return body.model;
}
async function uploadPicture(partId: string, key: string, blob: Blob): Promise<string> {
  const res = await fetch(`/api/parts/${partId}/drawing/picture?key=${key}`, { method: "PUT", headers: { "content-type": "image/png" }, body: blob });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "Couldn't keep the view's picture.");
  return body.href;
}
// The part's own mesh from its 3D model's file (the file the 3D window just loaded).
async function meshOf(model: ViewerModel): Promise<Mesh> {
  const k = model.placements[0]?.k ?? "";
  const partId = k.slice(k.lastIndexOf(":") + 1);
  const res = await fetch(model.studios[0] ?? "");
  if (!res.ok || !res.body) throw new Error(`The part's 3D file failed (${res.status}).`);
  const buf = await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  const mesh = decodeMeshes(buf).find((m) => m.partId === partId);
  if (!mesh) throw new Error("The part isn't in its 3D file.");
  return mesh;
}

async function postLock(partId: string, action: "unlock" | "lock", reason?: string) {
  const res = await fetch(`/api/parts/${partId}/drawing/lock`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, reason }) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Couldn't change the drawing's lock.");
}

// The drawing editor (plan/auto-drawings.md): small on purpose. Every automatic note and
// dimension can be retyped, hidden or moved; members add notes (a fit, a tapped screw, plain
// words) and dimensions (Onshape-style: points or an edge, or a hole's Ø). Nothing else.
// `load` / `store` stand in for the part's drawing route on /dev/drawing (no Onshape locally).
export function DrawingEditor({
  partId,
  onClose,
  load = (id) => fetchDrawing(id, { live: true }),
  store,
  setLock = postLock,
  loadBody = fetchBody,
  loadModel = fetchModel,
  savePicture = uploadPicture,
}: {
  partId: string;
  onClose: () => void;
  load?: (partId: string) => Promise<DrawingResponse>;
  store?: (edits: DrawingEdits) => Promise<void>;
  // Unlock / Lock again (plan/drawing-lock.md); /dev/drawing passes a stand-in.
  setLock?: (partId: string, action: "unlock" | "lock", reason?: string) => Promise<void>;
  // Add view's geometry, 3D model and picture upload; /dev/drawing passes stand-ins.
  loadBody?: (partId: string) => Promise<Body>;
  loadModel?: (partId: string) => Promise<ViewerModel>;
  savePicture?: (partId: string, key: string, blob: Blob) => Promise<string>;
}) {
  useHelpTopic("drawing");
  const [data, setData] = useState<DrawingResponse | null>(null);
  const h = useHistory();
  const { edits, change } = h;
  const [mode, setMode] = useState<Mode>({ kind: "idle" });
  const [pop, setPop] = useState<Pop | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<"regenerate" | "delete" | null>(null);
  const [loads, setLoads] = useState(0); // bumped by Regenerate to fetch the new drawing
  const sheet = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDialogElement>(null);
  const drag = useRef<Drag | null>(null);
  const swallow = useRef(false);
  const [hover, setHover] = useState<Hit | null>(null);
  const [selected, setSelected] = useState<Item | null>(null);
  const [dragging, setDragging] = useState<Part | null>(null); // what a drag in progress holds
  const [pointer, setPointer] = useState<Pt | null>(null);
  // Shift held: after one edge, a click on empty paper gives its length instead of a note.
  const [shift, setShift] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null); // a double-clicked item: focus its field
  // Added views as made (from the response, then as they're added); edits.extra says which show.
  const [extras, setExtras] = useState<ExtraView[]>([]);
  const [adding, setAdding] = useState<{ model: ViewerModel; body: Body } | null>(null);
  const [addBusy, setAddBusy] = useState(false);
  useEffect(() => frame.current?.showModal(), []);
  const router = useRouter();
  // Released and locked: read-only, the drawing the shop prints (plan/drawing-lock.md).
  const locked = data?.lock?.state === "locked";
  const unlockedLock = data?.lock?.state === "open" ? data.lock : null;
  const [reason, setReason] = useState<string | null>(null); // the Unlock form, open
  const [lockBusy, setLockBusy] = useState(false);

  const { reset } = h;
  useEffect(() => {
    load(partId)
      .then((r) => {
        setData(r);
        setExtras(r.extraViews ?? []);
        reset(r.edits ?? {});
      })
      .catch((e: Error) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset is stable enough; refetch only on part / Regenerate
  }, [partId, loads]);

  const items = useFitItems();
  const openFitLink = useOpenFitLink();
  // The views where members put them; the edits go on unturned (`flat`), then each view turns.
  const shownExtras = useMemo(() => extras.filter((x) => edits.extra?.some((e) => e.key === x.key)), [extras, edits.extra]);
  const base = useMemo(() => (data ? layoutFor(data.part, data.title, edits, shownExtras) : null), [data, edits, shownExtras]);
  const flat = useMemo(() => (base ? applyEdits(base, edits) : null), [base, edits]);
  const drawing = useMemo(() => (flat ? turnViews(flat) : null), [flat]);
  // Notes linked to a part or item (picked, or matched by name) open its window when clicked.
  const targets = useMemo(() => linkTargets(data?.fitParts ?? [], items), [data, items]);
  const linked = useMemo(() => (drawing ? linkNotes(drawing, targets) : null), [drawing, targets]);
  const svg = useMemo(() => (linked ? drawingSvg(linked, { live: true }) : ""), [linked]);

  const added = edits.added ?? [];
  const addedDims = edits.dims ?? [];
  const hidden = new Set(edits.hidden ?? []);
  // An overall size a member dimensioned by hand isn't drawn (or listed) twice.
  const coveredByHand = (id: string) => !!base && ((id === "dim:overall-x" && overallDrawn(base, edits, "x")) || (id === "dim:overall-y" && overallDrawn(base, edits, "y")));

  function sheetPoint(e: { clientX: number; clientY: number }): Pt | null {
    const box = sheet.current?.getBoundingClientRect();
    if (!box || !drawing) return null;
    return [((e.clientX - box.left) / box.width) * drawing.sheet.w, ((e.clientY - box.top) / box.height) * drawing.sheet.h];
  }
  // The hole pressed: the smallest around the point (a stepped hole's rings share a centre), else
  // the nearest rim.
  const holeAt = (p: Pt): Hole | undefined => {
    const near = (drawing?.holes ?? []).filter((x) => !x.circle && dist(x.at, p) <= x.r + 3);
    const around = near.filter((x) => dist(x.at, p) <= x.r).sort((a, b) => a.r - b.r);
    return around[0] ?? near.sort((a, b) => dist(a.at, p) - a.r - (dist(b.at, p) - b.r))[0];
  };
  const viewOf = (key?: string) => (key ? drawing?.views.find((v) => v.key === key) : undefined);
  // A sheet point as it sits on the view unturned, where the edits are kept.
  const toFlat = (key: string | undefined, p: Pt): Pt => {
    const v = viewOf(key);
    return v ? viewXf(v).inv(p) : p;
  };
  const flatNote = (id: string) => flat?.notes.find((n) => n.id === id);
  const flatDim = (id: string) => flat?.dims.find((n) => n.id === id);
  // Inside a view's (turned) box.
  const viewAt = (p: Pt) =>
    [...(drawing?.views ?? [])].reverse().find((v) => {
      const q = viewXf(v).inv(p);
      return q[0] >= v.x - 1 && q[0] <= v.x + v.w * v.s + 1 && q[1] >= v.y - 1 && q[1] <= v.y + v.h * v.s + 1;
    });
  const boxCentre = (n: Note): Pt => {
    const { rect } = noteBox(n.text, n.at);
    return [(rect.x0 + rect.x1) / 2, (rect.y0 + rect.y1) / 2];
  };

  // The point the Dimension tool would take under p: a hole centre or a corner / line end
  // within 2.5 mm, on `view` when given.
  function snapAt(p: Pt, view?: string): Snap | null {
    let best: Snap | null = null;
    let bestD = 2.5;
    for (const s of drawing?.snaps ?? []) {
      if (view && s.view !== view) continue;
      const d = dist(s.at, p) - (s.kind === "center" ? 0.5 : 0); // centres win ties
      if (d < bestD) [best, bestD] = [{ at: s.at, view: s.view }, d];
    }
    return best;
  }
  const edgeAt = (p: Pt) => drawing?.edges.find((e) => segDist(p, e.a, e.b) < 1.2);
  // The hole or circle whose rim is under p (the nearest), unless p is nearer a point to snap to
  // (a small hole's centre wins only when clicked nearer the centre than the rim), as in Onshape
  // (Harel, 2026-12-19).
  function holeEdgeAt(p: Pt) {
    let best: Hole | undefined;
    let bestD = 1.2;
    for (const x of drawing?.holes ?? []) {
      const d = Math.abs(dist(x.at, p) - x.r);
      if (d < bestD) [best, bestD] = [x, d];
    }
    if (!best) return undefined;
    const snap = snapAt(p);
    return snap && dist(snap.at, p) < bestD ? undefined : best;
  }
  // After a circle's rim (its Ø waiting to be placed), another circle, a point or a line in the
  // same view dimensions from its centre instead, as in Onshape (Harel, 2026-12-19): centre to
  // centre, centre to the point, or square to the line.
  function fromRim(p: Pt): { a: Snap; b: Snap; dir?: DimDir; rim?: Hole; snap?: Snap; edge?: Edge } | null {
    if (mode.kind !== "text" || !mode.preset?.dia || !mode.hole) return null;
    const h = mode.hole;
    const view = h.view;
    const a = { at: h.at, view };
    const rim = holeEdgeAt(p);
    if (rim?.id === h.id) return null;
    if (rim && rim.view === view) return { a, b: { at: rim.at, view }, rim };
    const snap = snapAt(p, view);
    if (snap && dist(snap.at, h.at) > 0.05) return { a, b: snap, snap };
    const edge = edgeAt(p);
    if (!edge || edge.view !== view) return null;
    const b = project(h.at, edge.a, edge.b).at;
    if (dist(b, h.at) < 0.05) return null;
    return { a, b: { at: b, view }, edge, ...(axisAligned(toFlat(view, h.at), toFlat(view, b)) ? {} : { dir: "a" as const }) };
  }

  // After a first point: the line under p, for the distance square to it.
  function fromPoint(a: Snap, p: Pt): { a: Snap; b: Snap; dir?: DimDir; edge: Edge } | null {
    const edge = drawing?.edges.find((e) => e.view === a.view && segDist(p, e.a, e.b) < 1.2 && dist(project(a.at, e.a, e.b).at, a.at) > 0.05);
    if (!edge) return null;
    const b = project(a.at, edge.a, edge.b).at;
    return { a, b: { at: b, view: a.view }, edge, ...(axisAligned(toFlat(a.view, a.at), toFlat(a.view, b)) ? {} : { dir: "a" as const }) };
  }
  const holeCentredAt = (s: Snap) => drawing?.holes.filter((x) => !x.circle && x.view === s.view && dist(x.at, s.at) < 0.05).sort((a, b) => a.r - b.r)[0];

  // The note or dimension under a sheet point: arrow tips first (small, often inside a text's
  // reach), then texts, then dimensions.
  function itemAt(p: Pt): Hit | null {
    if (!drawing) return null;
    // The selected view's handles first.
    const sel = selected?.type === "view" ? viewOf(selected.id) : undefined;
    if (sel) {
      if (dist(knob(sel).at, p) <= HANDLE) return { id: sel.key, type: "view", part: "rotate" };
      const corner = viewCorners(sel).findIndex((c) => dist(c, p) <= HANDLE);
      if (corner >= 0) return { id: sel.key, type: "view", part: "scale", corner };
    }
    for (const n of drawing.notes) {
      const tip = tipsOf(n).findIndex((q) => dist(q, p) <= 2.5);
      if (tip >= 0) return { id: n.id, type: "note", part: "arrow", tip };
    }
    const box = [...drawing.notes].reverse().find((n) => inside(p, textRect(n)));
    if (box) return { id: box.id, type: "note", part: "text" };
    const dim = [...drawing.dims].reverse().find((d) => dimHit(d, p));
    if (dim) return { id: dim.id, type: "dim", part: "line" };
    const v = viewAt(p);
    return v ? { id: v.key, type: "view", part: "move" } : null;
  }

  const isAddedNote = (id: string) => added.some((a) => a.id === id);
  const isAddedDim = (id: string) => addedDims.some((a) => a.id === id);

  // Place a new note: its arrow tip is kept against the part (and its hole), its text beside it.
  // `record: false` while its popup is open: closing the popup makes the undo step.
  function addNote(text: string, at: Pt, leader: Pt | undefined, hole: Hole | undefined, extra: Partial<NonNullable<DrawingEdits["added"]>[number]> = {}, record = true) {
    if (!drawing) return;
    const ref = leader ? sheetToRef(drawing, leader, hole ? { view: hole.view, hole: hole.id, centre: !extra.dia } : {}) : null;
    const id = `note:${Date.now()}`;
    const flatAt = ref ? toFlat(ref.v, at) : at;
    change(
      {
        ...edits,
        added: [...added, { id, text, at: flatAt, ...(leader ? { leader } : {}), ...(ref ? { ref, off: minus(flatAt, toFlat(ref.v, leader!)) } : {}), ...extra }],
      },
      { record },
    );
    setSelected({ id, type: "note" });
    return id;
  }

  // The popup: where the press was, in the dialog (it fills the screen).
  const framePt = (e: { clientX: number; clientY: number }): Pt => {
    const box = frame.current?.getBoundingClientRect();
    return box ? [e.clientX - box.left, e.clientY - box.top] : [e.clientX, e.clientY];
  };
  const openPop = (id: string, type: Pop["type"], [x, y]: Pt, fresh: boolean) => setPop({ id, type, x, y, before: edits, fresh });
  // Closing keeps what it changed as one undo step; a new note left without words goes again
  // (says so: true, and the click that closed it does nothing more).
  function closePop(): boolean {
    if (!pop) return false;
    setPop(null);
    const a = pop.type === "note" ? added.find((x) => x.id === pop.id) : undefined;
    if (a && !a.dia && !a.text.trim()) {
      if (pop.fresh) change(pop.before, { record: false });
      else change(removed({ id: a.id, type: "note" }), { from: pop.before });
      return true;
    }
    if (edits !== pop.before) change(edits, { from: pop.before });
    return false;
  }
  function deletePop() {
    if (!pop) return;
    setPop(null);
    if (pop.fresh) change(pop.before, { record: false });
    else change(removed({ id: pop.id, type: pop.type }), { from: pop.before });
    setSelected(null);
  }
  // What the popup edits. A dimension (and a hole's Ø note): its tolerance and the words after its
  // number. Any other note: its words.
  const isDiaNote = (id: string) => !!added.find((x) => x.id === id)?.dia;
  // The drawing gives a shaft's length ±0.1 by itself; zero there takes it off (Harel, 2026-12-23).
  const ownTol = (id: string) => base?.dims.find((d) => d.id === id)?.tol;
  const tolOf = (id: string): Tol => edits.tol?.[id] ?? ownTol(id) ?? [0, 0];
  const setTol = (id: string, t: Tol) => {
    const rest = without(edits.tol, id);
    const zero = Math.abs(t[0]) < 1e-9 && Math.abs(t[1]) < 1e-9;
    change({ ...edits, tol: zero && !ownTol(id) ? rest : { ...rest, [id]: [round3(t[0]), round3(t[1])] } }, { record: false });
  };
  function wordsOf(p: Pop): string {
    if (p.type === "dim" || isDiaNote(p.id)) return edits.after?.[p.id] ?? "";
    const a = added.find((x) => x.id === p.id);
    return a ? a.text : (edits.text?.[p.id] ?? base?.notes.find((n) => n.id === p.id)?.text ?? "");
  }
  function setWords(p: Pop, t: string) {
    const opts = { record: false };
    if (p.type === "dim" || isDiaNote(p.id)) return change({ ...edits, after: t ? { ...edits.after, [p.id]: t } : without(edits.after, p.id) }, opts);
    if (isAddedNote(p.id)) return change({ ...edits, added: added.map((x) => (x.id === p.id ? { ...x, text: t } : x)) }, opts);
    change({ ...edits, text: { ...edits.text, [p.id]: t } }, opts);
  }
  // A note made with Fit names what it fits, so a click on it opens that part or item.
  function setWordsAndLink(p: Pop, t: string, target: FitTarget | null) {
    const a = added.find((x) => x.id === p.id);
    if (!a) return setWords(p, t);
    const link = target ? { fitTargetName: target.name, ...(target.kind === "part" ? { fitPartId: target.id, fitInventoryItemId: undefined } : { fitInventoryItemId: target.id, fitPartId: undefined }) } : {};
    const next = { ...edits, added: added.map((x) => (x.id === p.id ? { ...x, ...link, ...(x.dia ? {} : { text: t }) } : x)) };
    change(a.dia ? { ...next, after: t ? { ...edits.after, [p.id]: t } : without(edits.after, p.id) } : next, { record: false });
  }
  // A fit note's fit and what it fits, changed from the side panel (Harel, 2026-12-19): its words'
  // "<fit> fit for <name>" swapped for the new one (put first if the words no longer hold it).
  function refit(a: Added, fit: Fit, target: FitTarget) {
    const words = a.dia ? (edits.after?.[a.id] ?? "") : a.text;
    const was = fitOfWords(words);
    // The words may hold it on one line or two, whichever the popup wrote: kept as they were.
    const sep = ["\n", " "].find((x) => was && words.includes(`${was} fit for${x}${a.fitTargetName}`)) ?? null;
    const head = (x: string) => `${fit} fit for${x}${target.name}`;
    const t = sep != null ? words.replace(`${was} fit for${sep}${a.fitTargetName}`, head(sep)) : words.trim() ? `${head("\n")}\n${words}` : head("\n");
    const link = { fitTargetName: target.name, ...(target.kind === "part" ? { fitPartId: target.id, fitInventoryItemId: undefined } : { fitInventoryItemId: target.id, fitPartId: undefined }) };
    const next = { ...edits, added: added.map((x) => (x.id === a.id ? { ...x, ...link, ...(a.dia ? {} : { text: t }) } : x)) };
    change(a.dia ? { ...next, after: { ...edits.after, [a.id]: t } } : next);
  }
  const fitTargetOf = (a: Added): FitTarget | null => {
    if (!a.fitTargetName) return null;
    if (a.fitPartId) return { kind: "part", id: a.fitPartId, name: a.fitTargetName, thumbUrl: data?.fitParts.find((p) => p.id === a.fitPartId)?.thumbUrl ?? null };
    if (a.fitInventoryItemId) return { kind: "item", id: a.fitInventoryItemId, name: a.fitTargetName, thumbUrl: items?.find((i) => i.id === a.fitInventoryItemId)?.thumbUrl ?? null };
    return null;
  };
  // Where a note's arrows point, on the part: the first, then its others (edits.points, else the
  // drawing's own).
  function pointsOf(id: string): DrawingRef[] {
    const n = flatNote(id);
    if (!base || !n?.leader) return [];
    const a = added.find((x) => x.id === id);
    const own = base.notes.find((x) => x.id === id)?.points ?? [];
    const first = a ? a.ref : (edits.tips?.[id] ?? (edits.arrows?.[id] ? undefined : own[0]));
    return [first ?? refAt(base, n.leader), ...(edits.points?.[id] ?? own.slice(1))].filter((r): r is Ref => !!r);
  }
  // The drawn edge under p, straight or curved, on any view: its nearest point, and what to light up
  // (a straight run, or the whole curve).
  function lineAt(p: Pt): { at: Pt; d: number; pts: Pt[]; view: string } | null {
    let best: { at: Pt; d: number; pts: Pt[]; view: string } | null = null;
    for (const l of drawing?.lines ?? []) {
      if (l.stroke !== "visible" || !l.view) continue; // not centre lines or hatching
      for (let i = 1; i < l.pts.length; i++) {
        const [a, b] = [l.pts[i - 1], l.pts[i]];
        const d = segDist(p, a, b);
        if (d >= (best?.d ?? EDGE_REACH)) continue;
        const on = project(p, a, b);
        best = { at: on.inside ? on.at : dist(p, a) < dist(p, b) ? a : b, d, pts: l.pts.length <= 5 ? [a, b] : l.pts, view: l.view };
      }
    }
    return best;
  }
  // What a press for a note's arrow takes (Harel, 2026-12-24: edges too): a hole's edge, any drawn
  // edge, a hole's centre (a Ø note: its edge), whichever is nearest; or right there.
  function arrowPick(id: string, p: Pt): { ref: DrawingRef | null; rim?: Hole; centre?: Hole; edge?: Pt[] } {
    if (!drawing) return { ref: null };
    const rim = holeEdgeAt(p);
    if (rim) return { ref: sheetToRef(drawing, p, { view: rim.view, hole: rim.id }), rim };
    const hole = holeAt(p);
    const line = lineAt(p);
    if (line && (!hole || line.d < dist(hole.at, p))) return { ref: sheetToRef(drawing, line.at, { view: line.view }), edge: line.pts };
    if (!hole) return { ref: refAt(drawing, p) };
    const dia = isDiaNote(id);
    return { ref: sheetToRef(drawing, p, { view: hole.view, hole: hole.id, centre: !dia }), ...(dia ? { rim: hole } : { centre: hole }) };
  }
  // A note pointing at these places instead; its text stays where it is. None: its arrow is off.
  function setPoints(id: string, refs: DrawingRef[]) {
    const n = drawing?.notes.find((x) => x.id === id);
    const fn = flatNote(id);
    if (!base || !n || !fn) return;
    const opts = { record: false };
    const [first, ...rest] = refs;
    const a = added.find((x) => x.id === id);
    if (!a) {
      const tips = first ? { ...edits.tips, [id]: first } : without(edits.tips, id);
      return change({ ...edits, arrows: without(edits.arrows, id), tips, points: first ? { ...edits.points, [id]: rest } : without(edits.points, id) }, opts);
    }
    const kept = { ...a };
    delete kept.leader;
    delete kept.ref;
    delete kept.off;
    const tip = first && refToSheet(base, first);
    // The text's place on the unturned view its first arrow is on.
    const c = boxCentre(n);
    const at: Pt = !tip ? n.at : first.v === fn.view ? fn.at : plus(n.at, minus(toFlat(first.v, c), c));
    const next: Added = { ...kept, at, ...(tip ? { ref: first, leader: tip, off: minus(at, tip) } : {}) };
    change({ ...edits, added: added.map((x) => (x.id === id ? next : x)), points: rest.length && tip ? { ...edits.points, [id]: rest } : without(edits.points, id) }, opts);
  }
  // Add arrow: one more place, or the arrow already there taken off (its last one stays: No arrow
  // is for that).
  function toggleArrow(id: string, p: Pt) {
    const n = drawing?.notes.find((x) => x.id === id);
    const { ref } = arrowPick(id, p);
    if (!n || !ref) return;
    const refs = pointsOf(id);
    const tips = tipsOf(n);
    const i = refs.findIndex((r, k) => (!!tips[k] && dist(tips[k], p) <= TIP_REACH) || (!!ref.hole && ref.ang == null && r.hole === ref.hole && r.v === ref.v && r.ang == null));
    if (i < 0) setPoints(id, [...refs, ref]);
    else if (refs.length > 1) setPoints(id, refs.filter((_, k) => k !== i));
  }

  function onSheetClick(e: React.MouseEvent) {
    if (swallow.current) {
      swallow.current = false;
      return;
    }
    const at = sheetPoint(e);
    const shiftDown = e.shiftKey;
    if (!at || !drawing) return;
    if (mode.kind === "arrowFor") return toggleArrow(mode.id, at);
    // A press elsewhere closes the popup, then does what it would have done.
    if (closePop()) return;
    const fp = framePt(e);
    if (mode.kind === "idle") {
      const hit = itemAt(at);
      if (hit) {
        setSelected({ id: hit.id, type: hit.type });
        // A click (not a drag) on a note linked to a part or item opens its window.
        const link = hit.part === "text" ? linked?.notes.find((n) => n.id === hit.id)?.link : undefined;
        if (link) openFitLink.open(link);
        return;
      }
      setSelected(null);
      return;
    }
    if (mode.kind === "text") {
      const pair = fromRim(at);
      if (pair) return setMode({ kind: "dimPlace", a: pair.a, b: pair.b, ...(pair.dir ? { dir: pair.dir } : {}) });
      const leader = mode.hole ? (mode.preset?.dia ? onEdge(mode.hole, at) : mode.hole.at) : mode.leader;
      const id = addNote("", at, leader, mode.hole, mode.preset?.dia ? { dia: true } : {}, false);
      setMode({ kind: "dim1" });
      if (id) openPop(id, "note", fp, true);
      return;
    }
    if (mode.kind === "dim1") {
      const rim = holeEdgeAt(at);
      if (rim) return setMode({ kind: "text", hole: rim, preset: { dia: true } });
      const snap = snapAt(at);
      if (snap) return setMode({ kind: "dim2", a: snap });
      const edge = edgeAt(at);
      if (edge) return setMode({ kind: "dimEdge", edge, pick: project(at, edge.a, edge.b).at });
      // A dimension or note already there: its popup.
      const hit = itemAt(at);
      if (hit && hit.type !== "view") {
        setSelected({ id: hit.id, type: hit.type });
        return openPop(hit.id, hit.type, fp, false);
      }
      const hole = holeAt(at);
      if (hole) return setMode({ kind: "text", hole });
      // Empty paper: a note right here.
      const id = addNote("", at, undefined, undefined, {}, false);
      if (id) openPop(id, "note", fp, true);
      return;
    }
    if (mode.kind === "dimEdge") {
      const e = mode.edge;
      const view = e.view;
      const other = drawing.edges.find((f) => f.view === view && !sameEdge(e, f) && segDist(at, f.a, f.b) < 1.2 && parallelEdges(e, f));
      const snap = other ? null : snapAt(at, view);
      let pair: [Pt, Pt] | null = null;
      if (other) pair = acrossEdges(e, other);
      else if (snap && segDist(snap.at, e.a, e.b) > 0.05) pair = [snap.at, project(snap.at, e.a, e.b).at];
      if (pair) {
        const dir: DimDir | undefined = axisAligned(toFlat(view, pair[0]), toFlat(view, pair[1])) ? undefined : "a";
        return setMode({ kind: "dimPlace", a: { at: pair[0], view }, b: { at: pair[1], view }, ...(dir ? { dir } : {}) });
      }
      // Nothing to measure to: a note here pointing at the edge; Shift: the edge's own length.
      if (!shiftDown) {
        const id = addNote("", at, mode.pick, undefined, {}, false);
        setMode({ kind: "dim1" });
        if (id) openPop(id, "note", fp, true);
        return;
      }
      const [fa, fb] = [toFlat(view, e.a), toFlat(view, e.b)];
      const id = createDim({ at: e.a, view }, { at: e.b, view }, axisAligned(fa, fb) ? chooseDir(fa, fb, toFlat(view, at)) : "a", at);
      if (id) openPop(id, "dim", fp, true);
      return;
    }
    if (mode.kind === "dim2") {
      const snap = snapAt(at, mode.a.view);
      if (snap) {
        if (dist(snap.at, mode.a.at) > 0.05) setMode({ kind: "dimPlace", a: mode.a, b: snap });
        return;
      }
      const to = fromPoint(mode.a, at);
      if (to) return setMode({ kind: "dimPlace", ...to });
      // Empty paper: a note here pointing at the point, a hole's centre or a corner.
      const id = addNote("", at, mode.a.at, holeCentredAt(mode.a), {}, false);
      setMode({ kind: "dim1" });
      if (id) openPop(id, "note", fp, true);
      return;
    }
    if (mode.kind === "dimPlace") {
      const v = mode.a.view;
      const id = createDim(mode.a, mode.b, mode.dir ?? chooseDir(toFlat(v, mode.a.at), toFlat(v, mode.b.at), toFlat(v, at)), at);
      if (id) openPop(id, "dim", fp, true);
    }
  }

  // Where a dimension's line goes for the pointer at p: y or x for horizontal / vertical, the
  // distance beside the a-b line for aligned (in dimFrame's own sense of beside).
  // While placing, the text slides along the line with the pointer, as in Onshape (Harel,
  // 2026-12-19): back home within 2 mm, as when dragged.
  const slideFor = (dim: Dim, p: Pt) => {
    const f = dimFrame(dim);
    const t = f.local(p)[0] - f.home;
    return Math.abs(t) < 2 ? 0 : t;
  };
  const lineAtFor = (a: Pt, b: Pt, dir: DimDir, p: Pt) => (dir === "h" ? p[1] : dir === "v" ? p[0] : dimFrame({ id: "", a, b, dir, at: 0, text: "" }).local(p)[1]);

  // `dir` is in the view's own unturned frame, where the dimension is kept. Its popup opens next,
  // so no undo step yet (closing the popup makes it).
  function createDim(a: Snap, b: Snap, dir: DimDir, p: Pt) {
    if (!drawing) return;
    const [ra, rb] = [sheetToRef(drawing, a.at, { view: a.view }), sheetToRef(drawing, b.at, { view: a.view })];
    if (!ra || !rb) return;
    const id = `dim:${Date.now()}`;
    const [fa, fb] = [toFlat(a.view, a.at), toFlat(a.view, b.at)];
    const fp = toFlat(a.view, p);
    const lineAt = lineAtFor(fa, fb, dir, fp);
    const off = dir === "a" ? lineAt : dimOff(fa, fb, dir, lineAt);
    const tx = slideFor({ id, a: fa, b: fb, dir, at: lineAt, text: fmt(measure(drawing, a.view, fa, fb, dir)) }, fp);
    change({ ...edits, dims: [...addedDims, { id, a: ra, b: rb, dir, off, ...(tx ? { tx } : {}) }] }, { record: false });
    setSelected({ id, type: "dim" });
    setMode({ kind: "dim1" }); // keep dimensioning, as Onshape does, until Esc
    return id;
  }

  // Dragging writes the move as a shift from where the drawing put the item, or for added items
  // against the part, so it survives the drawing being made again.
  function moveTo(d: Drag, sheetP: Pt, fine = false) {
    if (!base || !drawing) return;
    const id = d.item.id;
    const opts = { record: false };
    if (d.item.type === "view") return moveView(d, sheetP, fine);
    if (d.item.type === "dim") {
      const shown = flatDim(id);
      if (!shown) return;
      const p = toFlat(shown.view, sheetP);
      // Across the line moves the line; along it slides the text (back home within 2 mm).
      const f = dimFrame(shown);
      const [along, across] = f.local(p);
      const lineAt = across - d.off[1];
      let tx = along - d.off[0] - f.home;
      if (Math.abs(tx) < 2) tx = 0;
      if (isAddedDim(id)) {
        const off = shown.dir === "a" ? lineAt : dimOff(shown.a, shown.b, shown.dir, lineAt);
        return change({ ...edits, dims: addedDims.map((x) => (x.id === id ? { ...x, off, tx } : x)) }, opts);
      }
      const auto = base.dims.find((x) => x.id === id);
      if (!auto) return;
      const delta = lineAt - auto.at;
      return change({ ...edits, shift: { ...edits.shift, [id]: shown.dir === "h" ? [tx, delta] : [delta, tx] } }, opts);
    }
    const fn = flatNote(id);
    if (d.part === "text") {
      const p = toFlat(fn?.view, sheetP);
      const at: Pt = [p[0] - d.off[0], p[1] - d.off[1]];
      const a = added.find((x) => x.id === id);
      if (a) return change({ ...edits, added: added.map((x) => (x.id === id ? { ...x, at, ...(x.ref && x.leader ? { off: minus(at, refToSheet(base, x.ref) ?? x.leader) } : {}) } : x)) }, opts);
      const auto = base.notes.find((x) => x.id === id);
      if (!auto) return;
      return change({ ...edits, moved: without(edits.moved, id), shift: { ...edits.shift, [id]: minus(at, auto.at) } }, opts);
    }
    // An arrow's tip, onto the edge or the hole's centre under it.
    const { ref } = arrowPick(id, sheetP);
    if (ref) setPoints(id, pointsOf(id).map((r, i) => (i === (d.tip ?? 0) ? ref : r)));
  }

  // A view dragged by its middle, a corner (resize, proportions kept, the far corner still) or its
  // turn handle. Its centre, scale and turn are kept by view key (edits.views).
  function moveView(d: Drag, p: Pt, fine: boolean) {
    const v = viewOf(d.item.id);
    if (!v) return;
    const xf = viewXf(v);
    let next = { cx: xf.c[0], cy: xf.c[1], s: v.s, ...(v.r ? { r: v.r } : {}) };
    if (d.part === "move") next = { ...next, cx: p[0] - d.off[0], cy: p[1] - d.off[1] };
    else if (d.part === "scale" && d.scale) {
      const { o, diag, s } = d.scale;
      const k = Math.max(0.05 / s, ((p[0] - o[0]) * diag[0] + (p[1] - o[1]) * diag[1]) / (diag[0] ** 2 + diag[1] ** 2 || 1));
      next = { ...next, s: Math.round(s * k * 1000) / 1000, cx: o[0] + (diag[0] * k) / 2, cy: o[1] + (diag[1] * k) / 2 };
    } else if (d.part === "rotate") {
      const r = snapTurn((Math.atan2(p[1] - xf.c[1], p[0] - xf.c[0]) * 180) / Math.PI + 90, fine);
      next = { cx: next.cx, cy: next.cy, s: next.s, ...(r ? { r } : {}) };
    }
    change({ ...edits, views: { ...edits.views, [v.key]: next } }, { record: false });
  }

  function onSheetPointerDown(e: React.PointerEvent) {
    // A new press: a drag that ended without its click (released off the sheet) mustn't eat this one.
    swallow.current = false;
    if (e.button !== 0 || mode.kind !== "idle" || !drawing) return;
    const p = sheetPoint(e);
    const hit = p && itemAt(p);
    if (!p || !hit) return;
    e.stopPropagation(); // no pan
    e.preventDefault();
    sheet.current?.setPointerCapture(e.pointerId);
    let off: Pt = [0, 0];
    let scale: Drag["scale"];
    if (hit.part === "text") {
      const n = flatNote(hit.id)!;
      off = minus(toFlat(n.view, p), n.at);
    }
    if (hit.part === "line") {
      // Where it was grabbed, in the dimension's own frame: along from its text, across from its line.
      const dm = flatDim(hit.id)!;
      const f = dimFrame(dm);
      const [along, across] = f.local(toFlat(dm.view, p));
      off = [along - f.tc, across - f.at];
    }
    const v = hit.type === "view" ? viewOf(hit.id) : undefined;
    if (v && hit.part === "move") off = minus(p, viewXf(v).c);
    if (v && hit.part === "scale") {
      const cs = viewCorners(v);
      const o = cs[(hit.corner! + 2) % 4];
      scale = { o, diag: minus(cs[hit.corner!], o), s: v.s };
    }
    drag.current = { item: { id: hit.id, type: hit.type }, part: hit.part, off, pointer: e.pointerId, moved: false, before: edits, tip: hit.tip, ...(scale ? { scale } : {}) };
    setHover(hit);
  }
  function onSheetPointerMove(e: React.PointerEvent) {
    const p = sheetPoint(e);
    if (!p) return;
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) {
      setPointer(p);
      if (e.shiftKey !== shift) setShift(e.shiftKey);
      if (mode.kind === "idle" && !e.buttons) {
        const hit = itemAt(p);
        if (hit?.id !== hover?.id || hit?.part !== hover?.part || hit?.tip !== hover?.tip || hit?.corner !== hover?.corner) setHover(hit);
      }
      return;
    }
    if (!d.moved) {
      d.moved = true;
      setDragging(d.part);
      setSelected(d.item);
      change(edits, { from: d.before }); // one undo step for the whole drag
    }
    moveTo(d, p, e.shiftKey);
  }
  function onSheetPointerUp(e: React.PointerEvent) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    setDragging(null);
    if (d.moved) swallow.current = true;
  }

  // Hide an automatic item, delete an added one.
  const isExtra = (key: string) => !!edits.extra?.some((x) => x.key === key);
  // The edits with a dimension or note gone: an added one deleted, the drawing's own hidden.
  function removed(it: Item): DrawingEdits {
    if (it.type === "dim" && isAddedDim(it.id)) return { ...edits, dims: addedDims.filter((x) => x.id !== it.id), tol: without(edits.tol, it.id), after: without(edits.after, it.id) };
    if (it.type === "note" && isAddedNote(it.id)) return { ...edits, added: added.filter((x) => x.id !== it.id), points: without(edits.points, it.id), tol: without(edits.tol, it.id), after: without(edits.after, it.id) };
    return { ...edits, hidden: [...new Set([...(edits.hidden ?? []), it.id])] };
  }
  const remove = (it: Item) => {
    // An added view goes (its dimensions and notes with it); the drawing's own views stay.
    if (it.type === "view") {
      if (isExtra(it.id)) {
        change({ ...edits, extra: edits.extra!.filter((x) => x.key !== it.id), views: without(edits.views, it.id) });
        setSelected(null);
      }
      return;
    }
    change(removed(it));
    setSelected(null);
  };
  const resetView = (key: string) => change({ ...edits, views: without(edits.views, key) });
  const toggle = (id: string) => change({ ...edits, hidden: hidden.has(id) ? [...hidden].filter((x) => x !== id) : [...hidden, id] });
  // "Check at QA" (Harel, 2026-12-17): a marked dimension or note is a line of the part's QA
  // checklist, reading what the drawing shows there (lib/qa/).
  const marks = new Set(drawing ? qaMarks(drawing, edits) : []);
  const toggleQa = (id: string) => drawing && change(toggleQaMark(drawing, edits, id));
  // The drawing checklist (lib/drawing/checks.ts): ticked by the app as the sheet changes, or by hand.
  const machines = data?.machines ?? [];
  const checks = data ? drawingChecks(data.part, edits, machines, shownExtras) : [];
  const tickCheck = (id: string, on: boolean) => change(id === LOOK ? confirmLook(edits) : { ...edits, checks: [...(edits.checks ?? []).filter((x) => x !== id), ...(on ? [id] : [])] });
  const retype = (it: Item, t: string) => {
    if (it.type === "note" && isAddedNote(it.id)) change({ ...edits, added: added.map((x) => (x.id === it.id ? { ...x, text: t } : x)) });
    else if (it.type === "dim" && isAddedDim(it.id)) change({ ...edits, dims: addedDims.map((x) => (x.id === it.id ? { ...x, text: t } : x)) });
    else change({ ...edits, text: { ...edits.text, [it.id]: t } });
  };
  // Back to what the drawing made: its words and its place.
  const restore = (id: string) => {
    const strip = <T,>(m: Record<string, T> | undefined) => without(m, id);
    change({ ...edits, text: strip(edits.text), shift: strip(edits.shift), moved: strip(edits.moved), arrows: strip(edits.arrows), tips: strip(edits.tips), points: strip(edits.points), tol: strip(edits.tol), after: strip(edits.after) });
  };
  const edited = (id: string) => [edits.text, edits.shift, edits.moved, edits.arrows, edits.tips, edits.points, edits.tol, edits.after].some((m) => m && id in m);

  // Add view: the part's kept geometry and its 3D model, then the window.
  async function openAddView() {
    setAddBusy(true);
    setError(null);
    try {
      const [body, model] = await Promise.all([loadBody(partId), loadModel(partId)]);
      setAdding({ body, model });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAddBusy(false);
    }
  }
  // A straight view is made from the geometry; an angled one drawn as a picture and kept.
  // A section is cut from the mesh and measured (section.ts), named with the next free letter.
  async function addView(dir: V3, right: V3, cut?: SectionCut) {
    if (!adding || !base || !data) return;
    setAddBusy(true);
    setError(null);
    try {
      const key = `add${Date.now().toString(36)}`;
      const s = base.views[0]?.s ?? 1;
      let x: Extra = { key, dir, right };
      if (cut) {
        const h = sectionRight(cut.w, right);
        const taken = new Set((edits.extra ?? []).map((e) => e.sec?.name));
        const name = [..."ABCDEFGHJKLMNPQRSTUVWXYZ"].find((c) => !taken.has(c)) ?? "A";
        x = { key, dir: cut.w, right: h, sec: { ...sectionView(await meshOf(adding.model), adding.body, cut.w, h, cut.at), name, rev: data?.rev ?? null } };
      }
      let shown = extraView(adding.body, x);
      if (!shown) {
        const pic = await drawPicture(await meshOf(adding.model), adding.body, dir, right, s);
        const href = await savePicture(partId, key, pic.blob);
        x = { ...x, pic: { w: pic.w, h: pic.h, rev: data?.rev ?? null } };
        shown = { key, view: { w: pic.w, h: pic.h, lines: [], holes: [] }, href };
      }
      const view = shown;
      setExtras((list) => [...list, view]);
      change({ ...edits, extra: [...(edits.extra ?? []), x], views: withPlace(data.part, data.title, edits, shownExtras, view) });
      setSelected({ id: key, type: "view" });
      setAdding(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAddBusy(false);
    }
  }
  // Angled views and sections drawn from an older version of the part: drawn again from the same
  // angle, or cut in the same place.
  const stalePictures = (edits.extra ?? []).filter((x) => (x.pic ?? x.sec ?? x.out) && data?.rev && (x.pic ?? x.sec ?? x.out)!.rev !== data.rev);
  async function redrawPictures() {
    if (!base) return;
    setAddBusy(true);
    setError(null);
    try {
      const [body, model] = await Promise.all([loadBody(partId), loadModel(partId)]);
      const mesh = await meshOf(model);
      const redrawn = new Map<string, { x: Extra; view: ExtraView }>();
      for (const x of stalePictures) {
        if (x.sec) {
          const again: Extra = { ...x, sec: { ...sectionView(mesh, body, x.dir, x.right, x.sec.at), name: x.sec.name, rev: data?.rev ?? null } };
          redrawn.set(x.key, { x: again, view: extraView(body, again)! });
          continue;
        }
        if (x.out) {
          const again: Extra = { ...x, out: { ...outlineView(mesh, body, x.dir, x.right, x.out.iso), rev: data?.rev ?? null } };
          redrawn.set(x.key, { x: again, view: extraView(body, again)! });
          continue;
        }
        const s = edits.views?.[x.key]?.s ?? base.views[0]?.s ?? 1;
        const pic = await drawPicture(mesh, body, x.dir, x.right, s);
        const href = await savePicture(partId, x.key, pic.blob);
        redrawn.set(x.key, { x: { ...x, pic: { w: pic.w, h: pic.h, rev: data?.rev ?? null } }, view: { key: x.key, view: { w: pic.w, h: pic.h, lines: [], holes: [] }, href } });
      }
      setExtras((list) => list.map((v) => redrawn.get(v.key)?.view ?? v));
      change({ ...edits, extra: (edits.extra ?? []).map((x) => redrawn.get(x.key)?.x ?? x) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAddBusy(false);
    }
  }

  // A dropped connection says so and frees the buttons (and Ctrl+S) again.
  async function save() {
    setSaving(true);
    setError(null);
    try {
      if (store) {
        await store(edits);
        return h.setDirty(false);
      }
      // `at`: the drawing as loaded, so a save someone else made since is refused, not overwritten.
      const q = new URLSearchParams({ ...(data?.made ? { made: data.made } : {}), ...(data?.savedAt ? { at: data.savedAt } : {}) }).toString();
      const res = await fetch(`/api/parts/${partId}/drawing${q ? `?${q}` : ""}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(edits) });
      const answer = await res.json().catch(() => ({}));
      if (!res.ok) setError(answer.error ?? "Couldn't save.");
      else {
        // Its own next save goes from this one.
        if (answer.savedAt) setData((d) => (d ? { ...d, savedAt: answer.savedAt } : d));
        h.setDirty(false);
      }
    } catch (e) {
      setError(notSavedMessage(e));
    } finally {
      setSaving(false);
    }
  }

  // Make the drawing again from Onshape. Saved edits are kept; unsaved ones are lost.
  async function regenerate() {
    if (h.dirty && !(await askConfirm({ title: "Regenerate without saving your changes?", body: "Your unsaved edits are lost.", confirm: "Regenerate", danger: true }))) return;
    setBusy("regenerate");
    setError(null);
    try {
      const res = await fetch(`/api/parts/${partId}/drawing`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ force: true }) });
      if (!res.ok) return setError((await res.json().catch(() => ({}))).error ?? "Couldn't regenerate the drawing.");
      setLoads((n) => n + 1);
      router.refresh();
    } catch {
      setError("Couldn't regenerate the drawing. Check the connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function deleteDrawing() {
    if (!(await askConfirm({ title: "Delete this drawing and its notes?", confirm: "Delete", danger: true }))) return;
    setBusy("delete");
    setError(null);
    try {
      const res = await fetch(`/api/parts/${partId}/drawing`, { method: "DELETE" });
      if (!res.ok) return setError((await res.json().catch(() => ({}))).error ?? "Couldn't delete the drawing.");
      router.refresh();
      onClose();
    } catch {
      setError("Couldn't delete the drawing. Check the connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function lockAction(action: "unlock" | "lock") {
    if (action === "unlock" && !reason?.trim()) return setError("Say why it's being unlocked.");
    if (action === "lock" && h.dirty) return setError("Save first, then lock it again.");
    setLockBusy(true);
    setError(null);
    try {
      await setLock(partId, action, reason ?? undefined);
      setReason(null);
      setLoads((n) => n + 1);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLockBusy(false);
    }
  }

  const close = async () => {
    if (!h.dirty || (await askConfirm({ title: "Close without saving your changes?", body: "Your unsaved edits are lost.", confirm: "Discard", danger: true }))) onClose();
  };

  // Keys: Esc steps back, D or N the Dimension / Note tool, Delete hides / deletes, Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z), Ctrl+S.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  const onKey = (e: KeyboardEvent) => {
    if (locked) return; // read-only: only the dialog's own Esc
    const t = e.target as HTMLElement | null;
    const typing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    const mod = e.ctrlKey || e.metaKey;
    // The letter on the key, on a Hebrew keyboard too (Harel, 2026-12-23).
    const letter = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : /^Key[A-Z]$/.test(e.code) ? e.code[3].toLowerCase() : "";
    if (mod && letter === "s") {
      e.preventDefault();
      if (h.dirty && !saving) void save();
      return;
    }
    if (typing || adding) return; // Add view's window has its own keys
    if (mod && (letter === "z" || letter === "y")) setPop(null); // undo / redo past the popup's changes: it closes
    if (mod && letter === "z") {
      e.preventDefault();
      if (e.shiftKey) h.redo();
      else h.undo();
    } else if (mod && letter === "y") {
      e.preventDefault();
      h.redo();
    } else if (mod) return;
    else if (e.key === "Enter" && mode.kind === "arrowFor") {
      e.preventDefault();
      setMode({ kind: mode.back });
    } else if (e.key === "Escape") {
      // The dialog's own Esc (cancel) closes the editor only when nothing is in progress.
      if (mode.kind === "arrowFor") {
        e.preventDefault();
        setMode({ kind: mode.back });
      } else if (pop) {
        e.preventDefault();
        closePop();
      } else if (mode.kind !== "idle" || selected) {
        e.preventDefault();
        setMode({ kind: "idle" });
        setSelected(null);
      }
    } else if (letter === "d" || letter === "n") {
      closePop();
      setMode({ kind: "dim1" });
    }
    else if ((e.key === "Delete" || e.key === "Backspace") && selected) {
      e.preventDefault();
      remove(selected);
    }
  };
  useEffect(() => {
    keys.current = onKey;
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, []);

  const hint = HINTS[mode.kind];
  const busyMode = mode.kind !== "idle";

  // What follows the pointer while placing: the dimension being made, or the note's arrow and text.
  function preview(): string {
    if (!pointer || !drawing) return "";
    // A first edge alone previews a note pointing at it (Shift: its own length), until the pointer
    // is over something to measure to.
    if (mode.kind === "dimEdge" && !hoverTarget && !shift) return noteSvg({ id: "preview", kind: "custom", text: "Note", at: pointer, leader: mode.pick }, false);
    const fromEdge =
      mode.kind === "dimEdge" && !hoverTarget
        ? { a: { at: mode.edge.a, view: mode.edge.view }, b: { at: mode.edge.b, view: mode.edge.view }, dir: axisAligned(toFlat(mode.edge.view, mode.edge.a), toFlat(mode.edge.view, mode.edge.b)) ? undefined : ("a" as const) }
        : null;
    const fromCircle = fromRim(pointer);
    const placing = mode.kind === "dimPlace" ? mode : (fromEdge ?? fromCircle);
    if (placing) {
      // Worked out on the view unturned, then turned with it.
      const v = placing.a.view;
      const [fa, fb, fp] = [toFlat(v, placing.a.at), toFlat(v, placing.b.at), toFlat(v, pointer)];
      const dir = placing.dir ?? chooseDir(fa, fb, fp);
      const text = fmt(measure(drawing, v, fa, fb, dir));
      const dim: Dim = { id: "preview", a: fa, b: fb, dir, at: lineAtFor(fa, fb, dir, fp), text };
      dim.tx = slideFor(dim, fp);
      const pv = viewOf(v);
      return dimension(pv ? turnDim(dim, viewXf(pv)) : dim);
    }
    // A first point alone: a note pointing at it.
    if (mode.kind === "dim2" && !snapShown && !pointEdge) return noteSvg({ id: "preview", kind: "custom", text: "Note", at: pointer, leader: mode.a.at }, false);
    if (mode.kind === "arrowFor") {
      const n = drawing.notes.find((x) => x.id === mode.id);
      const tip = arrowShown?.ref && refToSheet(drawing, arrowShown.ref);
      return n && tip ? noteSvg({ ...n, text: n.text, leader: tip, more: undefined, link: undefined, tol: undefined }, false) : "";
    }
    if (mode.kind === "text") {
      const leader = mode.hole ? (mode.preset?.dia ? onEdge(mode.hole, pointer) : mode.hole.at) : mode.leader;
      const text = mode.preset?.dia ? `Ø${fmt(mode.hole?.d ?? 0)}` : "Note";
      return noteSvg({ id: "preview", kind: "custom", text, at: pointer, ...(leader ? { leader } : {}) }, false);
    }
    return "";
  }
  // After a first edge: the parallel edge or the point under the pointer that the next click takes.
  const parallelShown =
    pointer && mode.kind === "dimEdge" ? drawing?.edges.find((f) => f.view === mode.edge.view && !sameEdge(mode.edge, f) && segDist(pointer, f.a, f.b) < 1.2 && parallelEdges(mode.edge, f)) : undefined;
  // A rim under the pointer wins over a point, as the click does.
  const rimPick = pointer ? fromRim(pointer) : null;
  const rimShown = pointer && mode.kind === "dim1" ? holeEdgeAt(pointer) : rimPick?.rim;
  const snapShown =
    rimPick?.snap ??
    (pointer && !rimShown && (mode.kind === "dim1" || mode.kind === "dim2" || (mode.kind === "dimEdge" && !parallelShown))
      ? snapAt(pointer, mode.kind === "dim2" ? mode.a.view : mode.kind === "dimEdge" ? mode.edge.view : undefined)
      : null);
  const pointShown = mode.kind === "dimEdge" && snapShown && segDist(snapShown.at, mode.edge.a, mode.edge.b) > 0.05 ? snapShown : null;
  const hoverTarget = parallelShown ?? pointShown;
  const pointEdge = pointer && mode.kind === "dim2" && !snapShown ? (fromPoint(mode.a, pointer)?.edge ?? null) : null;
  const edgeShown = pointer && mode.kind === "dim1" && !snapShown ? (rimShown ? null : edgeAt(pointer)) : (parallelShown ?? rimPick?.edge ?? pointEdge);

  // Add arrow: what the next press points at, lit up.
  const arrowShown = pointer && mode.kind === "arrowFor" ? arrowPick(mode.id, pointer) : null;

  const outline = (it: Item | null, strong: boolean) => {
    if (!it || !drawing) return null;
    if (it.type === "view") {
      const v = viewOf(it.id);
      if (!v) return null;
      const cs = viewCorners(v);
      return <polygon points={cs.map((c) => c.join(",")).join(" ")} fill="none" stroke={strong ? "#2563EB" : "#38BDF8"} strokeWidth={0.3} strokeDasharray={strong ? "1.2 0.8" : undefined} />;
    }
    const r = it.type === "note" ? (() => {
      const n = drawing.notes.find((x) => x.id === it.id);
      return n && textRect(n);
    })() : (() => {
      const d = drawing.dims.find((x) => x.id === it.id);
      return d && dimBox(d);
    })();
    if (!r) return null;
    return <rect x={r.x0 - 1} y={r.y0 - 1} width={r.x1 - r.x0 + 2} height={r.y1 - r.y0 + 2} rx={0.8} fill={strong ? "rgba(249,115,22,0.10)" : "rgba(56,189,248,0.10)"} stroke={strong ? "#F97316" : "#38BDF8"} strokeWidth={0.3} />;
  };

  // Sizes and notes the part's new shape put in doubt, amber until confirmed or changed.
  const doubts = () =>
    drawing &&
    (edits.look ?? []).map(({ id }) => {
      const [n, d] = [drawing.notes.find((x) => x.id === id), drawing.dims.find((x) => x.id === id)];
      const r = n ? textRect(n) : d && dimBox(d);
      return r && <rect key={id} x={r.x0 - 1} y={r.y0 - 1} width={r.x1 - r.x0 + 2} height={r.y1 - r.y0 + 2} rx={0.8} fill="rgba(245,158,11,0.18)" stroke="#F59E0B" strokeWidth={0.4} />;
    });

  const hoverCursor =
    hover?.part === "move" ? "cursor-move" : hover?.part === "scale" ? (hover.corner! % 2 ? "cursor-nesw-resize" : "cursor-nwse-resize") : hover ? "cursor-grab" : "cursor-default";
  const cursor = dragging ? (dragging === "scale" ? hoverCursor : "cursor-grabbing") : busyMode ? "cursor-crosshair" : hoverCursor;
  // The selected view's dotted box, corner handles and turn handle (Google Docs' picture handles).
  const selView = mode.kind === "idle" && selected?.type === "view" ? viewOf(selected.id) : undefined;
  const handles = () => {
    if (!selView) return null;
    const k = knob(selView);
    const corner = viewCorners(selView)[1];
    return (
      <g>
        {isExtra(selView.key) && (
          <g className="pointer-events-auto cursor-pointer" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => (e.stopPropagation(), remove({ id: selView.key, type: "view" }))}>
            <title>Delete this view</title>
            <circle cx={corner[0] + 3.2} cy={corner[1] - 3.2} r={2} fill="#E11D48" />
            <path d={`M${corner[0] + 2.3} ${corner[1] - 4.1}l1.8 1.8m0 -1.8l-1.8 1.8`} stroke="#fff" strokeWidth={0.4} strokeLinecap="round" />
          </g>
        )}
        <line x1={k.from[0]} y1={k.from[1]} x2={k.at[0]} y2={k.at[1]} stroke="#2563EB" strokeWidth={0.3} />
        <circle cx={k.at[0]} cy={k.at[1]} r={1.4} fill="#fff" stroke="#2563EB" strokeWidth={0.35} />
        {viewCorners(selView).map((c, i) => (
          <rect key={i} x={c[0] - 1.1} y={c[1] - 1.1} width={2.2} height={2.2} fill="#2563EB" stroke="#fff" strokeWidth={0.25} transform={`rotate(${selView.r ?? 0} ${c[0]} ${c[1]})`} />
        ))}
      </g>
    );
  };

  // On document.body: inside the part card, pressing the sheet would scale the card (:active) and
  // pull the fixed editor into it. Clicks still bubble through React, so they stop here. A modal
  // <dialog>, so it opens above the part's details window it can be opened from.
  return createPortal(
    <dialog
      ref={frame}
      aria-label="Drawing editor"
      onCancel={(e) => {
        e.preventDefault();
        if (mode.kind === "idle" && !pop && !selected) close();
      }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className="modal-enter m-0 h-dvh max-h-none w-screen max-w-none flex-col border-0 bg-[#07090E]/95 p-3 text-fg backdrop-blur open:flex sm:p-5"
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 translate="no" dir="auto" className="min-w-0 basis-full truncate text-lg font-semibold text-white sm:flex-1 sm:basis-auto">{data?.title.name ?? "Drawing"}</h2>
        {locked ? (
          reason === null ? (
            <>
              <span className="rounded-md bg-sky-500/15 px-2 py-1 text-xs font-medium text-sky-200">Released</span>
              <button className="btn" onClick={() => setReason("")} title="Only admins and the CAD Team. The shop keeps printing the drawing as released until it's locked again.">
                Unlock to edit
              </button>
            </>
          ) : (
            <form
              className="flex flex-wrap items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                void lockAction("unlock");
              }}
            >
              <input autoFocus className="input h-9 w-64 max-w-full" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Why? (e.g. hole moved to 6.5)" aria-label="Why it's being unlocked" />
              <button className="btn-primary" disabled={lockBusy || !reason.trim()}>
                {lockBusy ? "Unlocking…" : "Unlock"}
              </button>
              <button type="button" className="btn" onClick={() => setReason(null)}>
                Cancel
              </button>
            </form>
          )
        ) : null}
        {unlockedLock && (
          <button className="btn" onClick={() => lockAction("lock")} disabled={lockBusy || h.dirty} title={h.dirty ? "Save first" : "This drawing becomes the one the shop prints"}>
            {lockBusy ? "Locking…" : "Lock again"}
          </button>
        )}
        {!locked && <button className="btn" onClick={regenerate} disabled={!data || !!busy} title="Make it again from Onshape (keeps saved notes and dimensions)">
          {busy === "regenerate" ? "Regenerating…" : "Regenerate"}
        </button>}
        {!locked && <button className="btn text-bad" onClick={deleteDrawing} disabled={!data || !!busy}>
          {busy === "delete" ? "Deleting…" : "Delete"}
        </button>}
        <button className="btn" onClick={() => downloadDrawing(partId, "pdf").catch((e: Error) => setError(e.message))} disabled={!drawing || h.dirty} title={h.dirty ? "Save first" : undefined}>
          PDF
        </button>
        {!locked && <button className="btn-primary" onClick={save} disabled={!h.dirty || saving} title="Ctrl+S">
          {saving ? "Saving…" : "Save"}
        </button>}
        <button className="press rounded-md p-2 text-white/70 hover:text-white pointer-coarse:p-2.5" onClick={close} aria-label="Close">
          <Icon name="close" />
        </button>
      </div>

      {/* The tools, as in Onshape's drawing toolbar: only the few this editor has. */}
      <div inert={locked} className={`mb-2 flex flex-wrap items-center gap-1.5 text-sm ${locked ? "opacity-40" : ""}`}>
        <ToolButton on={mode.kind === "idle"} onClick={() => (closePop(), setMode({ kind: "idle" }))} title="Select and move (Esc)">
          Select
        </ToolButton>
        <ToolButton on={mode.kind !== "idle"} onClick={() => (closePop(), setMode({ kind: "dim1" }), setSelected(null))} title="Dimension or note (D): click points or edges to dimension, empty paper for a note">
          Dimension / Note
        </ToolButton>
        <button className="btn h-8" onClick={openAddView} disabled={!drawing || addBusy || busyMode} title="Add a view of the part from any side">
          {addBusy && !adding ? "Loading…" : "Add view"}
        </button>
        {selected?.type === "view" && isExtra(selected.id) && (
          <button className="btn h-8 text-bad" onClick={() => remove(selected)} title="Delete this added view (Delete)">
            Delete view
          </button>
        )}
        <span className="mx-1 h-5 w-px bg-white/15" />
        <button className="btn h-8 px-2" onClick={h.undo} disabled={!h.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">
          ↶
        </button>
        <button className="btn h-8 px-2" onClick={h.redo} disabled={!h.canRedo} title="Redo (Ctrl+Y)" aria-label="Redo">
          ↷
        </button>
        {hint && (
          <span className="flex items-center gap-2 text-sky-300">
            {hint}
            <button className="btn py-0.5 text-xs" onClick={() => (mode.kind === "arrowFor" ? setMode({ kind: mode.back }) : (closePop(), setMode({ kind: "idle" })))}>
              {mode.kind === "arrowFor" ? "Done" : "Cancel"}
            </button>
          </span>
        )}
      </div>
      {error && <Notice tone="error" className="mb-2">{error}</Notice>}
      {locked && (
        <Notice tone="info" className="mb-2">
          Released · Unlock to edit. This is the drawing the shop prints for this part.
        </Notice>
      )}
      {unlockedLock && (
        <Notice tone="warning" className="mb-2">
          Unlocked{unlockedLock.reason ? <>: <span translate="no">{unlockedLock.reason}</span></> : ""}
          {unlockedLock.by ? <> (<span translate="no">{unlockedLock.by}</span>)</> : ""}.{" "}
          {data?.kept ? "The shop still prints the drawing as released. Lock it again to send them this one." : "The shop sees this drawing as it is. Lock it when it's done."}
        </Notice>
      )}
      {data?.part.sizesOff && !edits.checks?.includes("sizes") && <Notice tone="warning" className="mb-2">The overall sizes here differ from the 3D model&apos;s. Check them.</Notice>}
      {data?.outdated && (!data.oldViews || locked) && <Notice tone="warning" className="mb-2">{locked ? "The part changed in Onshape since this drawing was made. Unlock it to regenerate." : "The part changed in Onshape since this drawing was made. Regenerate it to update."}</Notice>}
      {(!data?.outdated || (data.oldViews && !locked)) && stalePictures.length > 0 && (
        <Notice tone="warning" className="mb-2">
          {stalePictures.length > 1 ? "Some added views show" : "An added view shows"} an older version of the part.{" "}
          <button className="underline" onClick={redrawPictures} disabled={addBusy}>
            {addBusy ? "Drawing…" : "Draw again"}
          </button>
        </Notice>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
        {drawing ? (
          // The whole sheet fits without scrollbars; the wheel or a pinch zooms, dragging empty paper pans when zoomed in.
          <ZoomStage aspect={drawing.sheet.w / drawing.sheet.h} className="min-h-[55dvh] flex-1 rounded-lg lg:h-[calc(100dvh-9rem)] lg:min-h-0">
            <div
              ref={sheet}
              onClick={locked ? (e) => openFitLink.fromTarget(e.target) : onSheetClick}
              onDoubleClick={(e) => {
                if (locked) return;
                // A dimension or note double-clicked: its popup (tolerance, words, Fit, Screw).
                const p = sheetPoint(e);
                const hit = p && mode.kind === "idle" && !pop ? itemAt(p) : null;
                if (hit && hit.type !== "view") openPop(hit.id, hit.type, framePt(e), false);
              }}
              onPointerDown={locked ? undefined : onSheetPointerDown}
              onPointerMove={locked ? undefined : onSheetPointerMove}
              onPointerUp={locked ? undefined : onSheetPointerUp}
              onPointerCancel={locked ? undefined : onSheetPointerUp}
              onPointerLeave={() => {
                if (!drag.current) setHover(null);
                setPointer(null);
              }}
              className={`relative h-full w-full touch-none select-none bg-white shadow-lg ${cursor}`}
            >
              <div className="h-full w-full [&>svg]:block [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
              <svg viewBox={`0 0 ${drawing.sheet.w} ${drawing.sheet.h}`} className="pointer-events-none absolute inset-0 h-full w-full">
                {(mode.kind === "idle" || mode.kind === "arrowFor") &&
                  drawing.notes
                    .filter((n) => mode.kind === "idle" || n.id === mode.id)
                    .flatMap((n) =>
                      tipsOf(n).map((q, i) => {
                        const on = hover?.id === n.id && hover.part === "arrow" && (hover.tip ?? 0) === i;
                        return <circle key={`${n.id} ${i}`} cx={q[0]} cy={q[1]} r={on ? 1.6 : 1.1} fill={on ? "#0EA5E9" : "rgba(14,165,233,0.25)"} stroke="#0EA5E9" strokeWidth={0.25} />;
                      }),
                    )}
                {mode.kind === "idle" && hover && hover.id !== selected?.id && outline(hover, false)}
                {outline(selected, true)}
                {doubts()}
                {handles()}
                {/* The Dimension tool: what it would pick, the points picked, the dimension being placed. */}
                {mode.kind === "dim2" && <circle cx={mode.a.at[0]} cy={mode.a.at[1]} r={1.2} fill="#F97316" />}
                {mode.kind === "dimEdge" && <line x1={mode.edge.a[0]} y1={mode.edge.a[1]} x2={mode.edge.b[0]} y2={mode.edge.b[1]} stroke="#F97316" strokeWidth={0.8} strokeLinecap="round" />}
                {mode.kind === "dimPlace" && (
                  <>
                    <circle cx={mode.a.at[0]} cy={mode.a.at[1]} r={1.2} fill="#F97316" />
                    <circle cx={mode.b.at[0]} cy={mode.b.at[1]} r={1.2} fill="#F97316" />
                  </>
                )}
                {snapShown && <circle cx={snapShown.at[0]} cy={snapShown.at[1]} r={1.5} fill="rgba(14,165,233,0.3)" stroke="#0EA5E9" strokeWidth={0.3} />}
                {edgeShown && <line x1={edgeShown.a[0]} y1={edgeShown.a[1]} x2={edgeShown.b[0]} y2={edgeShown.b[1]} stroke="#0EA5E9" strokeWidth={0.8} strokeLinecap="round" />}
                {arrowShown?.edge && <polyline points={arrowShown.edge.map((q) => q.join(",")).join(" ")} fill="none" stroke="#0EA5E9" strokeWidth={0.8} strokeLinecap="round" strokeLinejoin="round" />}
                {arrowShown?.rim && <circle cx={arrowShown.rim.at[0]} cy={arrowShown.rim.at[1]} r={arrowShown.rim.r} fill="none" stroke="#0EA5E9" strokeWidth={0.8} />}
                {arrowShown?.centre && <circle cx={arrowShown.centre.at[0]} cy={arrowShown.centre.at[1]} r={1.5} fill="rgba(14,165,233,0.3)" stroke="#0EA5E9" strokeWidth={0.3} />}
                {rimShown && <circle cx={rimShown.at[0]} cy={rimShown.at[1]} r={rimShown.r} fill="none" stroke="#0EA5E9" strokeWidth={0.8} />}
                {/* The circle picked first, its Ø (or a distance from its centre) still to place. */}
                {mode.kind === "text" && mode.preset?.dia && mode.hole && <circle cx={mode.hole.at[0]} cy={mode.hole.at[1]} r={mode.hole.r} fill="none" stroke="#F97316" strokeWidth={0.8} />}
                <g opacity={0.75} fill="#0369A1" dangerouslySetInnerHTML={{ __html: preview() }} />
              </svg>
            </div>
          </ZoomStage>
        ) : (
          <div className="min-h-0 flex-1">{!error && <p className="text-sm text-white/60">Loading the drawing…</p>}</div>
        )}

        <aside inert={locked} className={`${locked ? "opacity-60 " : ""}w-full shrink-0 space-y-3 overflow-auto rounded-lg border border-white/10 bg-[#0D111A] p-3 text-sm text-white lg:w-80`}>
          {data && <DrawingChecklist kind={drawingKind(data.part, machines)} checks={checks} onTick={tickCheck} />}
          {base && drawing && (
            <>
              {!!edits.look?.length && (
                <Section title="Check: the part changed">
                  {edits.look.map(({ id, was }) => {
                    const [n, d] = [drawing.notes.find((x) => x.id === id), drawing.dims.find((x) => x.id === id)];
                    const now = n ? noteLabel(n) : d ? dimLabel(d) : null;
                    return (
                      <div
                        key={id}
                        className="flex items-center gap-2 rounded-md border border-amber-400/50 bg-amber-400/5 p-2 text-xs"
                        onClick={() => (n || d) && setSelected({ id, type: n ? "note" : "dim" })}
                      >
                        <div className="min-w-0 flex-1 text-white/80">
                          <span translate="no" className="whitespace-pre-line tabular-nums">{was}</span>
                          {isGone(id) || now === null ? (
                            <span className="block text-amber-200">Not on the new shape</span>
                          ) : now !== was ? (
                            <span className="block text-amber-200">
                              Now: <span translate="no" className="whitespace-pre-line tabular-nums">{now}</span>
                            </span>
                          ) : (
                            <span className="block text-amber-200">Check that it&apos;s still right</span>
                          )}
                        </div>
                        <button className="btn py-0.5 text-xs active:scale-[0.98] pointer-coarse:min-h-9" onClick={(e) => (e.stopPropagation(), change(confirmLook(edits, id)))}>
                          OK
                        </button>
                      </div>
                    );
                  })}
                </Section>
              )}
              {Object.keys(edits.views ?? {}).length > 0 && (
                <Section title="Views moved">
                  {drawing.views
                    .filter((v) => edits.views?.[v.key])
                    .map((v) => (
                      <div key={v.key} className={`flex items-center gap-2 rounded-md border p-2 text-xs ${selected?.id === v.key ? "border-orange-400/70" : "border-white/10"}`} onClick={() => setSelected({ id: v.key, type: "view" })}>
                        <span className="flex-1 font-medium text-white/70">
                          {VIEW_LABELS[v.key.replace(/\d+$/, "")] ?? (v.href ? "Angled view" : "Added view")} <span className="tabular-nums text-white/40">{fmt(v.s)}:1{v.r ? ` · ${fmt(v.r)}°` : ""}</span>
                        </span>
                        <button className="btn py-0.5 text-xs" onClick={() => resetView(v.key)} title="Back to where the drawing put it">
                          Reset
                        </button>
                      </div>
                    ))}
                </Section>
              )}
              <Section title="Dimensions">
                {base.dims.filter((d) => !coveredByHand(d.id)).map((d) => (
                  <ItemRow
                    key={d.id}
                      qa={marks.has(d.id)}
                      onQa={() => toggleQa(d.id)}
                    label={DIM_LABELS[d.id] ?? "Dimension"}
                    value={edits.text?.[d.id] ?? ""}
                    placeholder={d.text}
                    hidden={hidden.has(d.id)}
                    edited={edited(d.id)}
                    selected={selected?.id === d.id}
                    hovered={hover?.id === d.id}
                    focus={focusId === d.id}
                    onFocused={() => setFocusId(null)}
                    onSelect={() => setSelected({ id: d.id, type: "dim" })}
                    onHover={(on) => setHover(on ? { id: d.id, type: "dim", part: "line" } : null)}
                    onText={(t) => retype({ id: d.id, type: "dim" }, t)}
                    onToggle={() => toggle(d.id)}
                    onRestore={() => restore(d.id)}
                  />
                ))}
                {addedDims.map((m) => {
                  const shown = drawing.dims.find((x) => x.id === m.id);
                  return (
                    <ItemRow
                      key={m.id}
                      qa={marks.has(m.id)}
                      onQa={() => toggleQa(m.id)}
                      label="Added dimension"
                      value={m.text ?? ""}
                      placeholder={shown?.text ?? "(its points are gone)"}
                      selected={selected?.id === m.id}
                      hovered={hover?.id === m.id}
                      focus={focusId === m.id}
                      onFocused={() => setFocusId(null)}
                      onSelect={() => setSelected({ id: m.id, type: "dim" })}
                      onHover={(on) => setHover(on ? { id: m.id, type: "dim", part: "line" } : null)}
                      onText={(t) => retype({ id: m.id, type: "dim" }, t)}
                      onDelete={() => remove({ id: m.id, type: "dim" })}
                    />
                  );
                })}
              </Section>
              <Section title="Notes">
                {base.notes.map((n) => (
                  <ItemRow
                    key={n.id}
                      qa={marks.has(n.id)}
                      onQa={() => toggleQa(n.id)}
                    label={NOTE_LABELS[n.kind]}
                    value={edits.text?.[n.id] ?? n.text}
                    multiline
                    hidden={hidden.has(n.id)}
                    edited={edited(n.id)}
                    selected={selected?.id === n.id}
                    hovered={hover?.id === n.id}
                    focus={focusId === n.id}
                    onFocused={() => setFocusId(null)}
                    onSelect={() => setSelected({ id: n.id, type: "note" })}
                    onHover={(on) => setHover(on ? { id: n.id, type: "note", part: "text" } : null)}
                    onText={(t) => retype({ id: n.id, type: "note" }, t)}
                    onToggle={() => toggle(n.id)}
                    onRestore={() => restore(n.id)}
                  />
                ))}
                {added.map((a) => {
                  const shown = drawing.notes.find((x) => x.id === a.id);
                  const target = fitTargetOf(a);
                  const fit = target ? (fitOfWords(a.dia ? (edits.after?.[a.id] ?? "") : a.text) ?? DEFAULT_FIT) : null;
                  return (
                    <ItemRow
                      key={a.id}
                      qa={marks.has(a.id)}
                      onQa={() => toggleQa(a.id)}
                      extra={
                        target && fit ? (
                          // A fit note: its fit and the part or item it fits, changed here.
                          <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                            <div className="flex flex-wrap gap-1">
                              {FITS.map((f) => (
                                <button key={f} className={`${f === fit ? "btn-primary" : "btn"} h-7 px-2 text-xs active:scale-[0.98] pointer-coarse:h-9`} aria-pressed={f === fit} onClick={() => f !== fit && refit(a, f, target)}>
                                  {f}
                                </button>
                              ))}
                            </div>
                            <FitPicker parts={data?.fitParts ?? []} value={target} onPick={(tg) => tg && refit(a, fit, tg)} />
                          </div>
                        ) : undefined
                      }
                      label={target ? (a.dia ? "Diameter · fit" : "Fit") : a.dia ? "Diameter" : "Added note"}
                      value={a.text}
                      placeholder={a.dia ? shown?.text.split("\n")[0] : undefined}
                      multiline={!a.dia}
                      selected={selected?.id === a.id}
                      hovered={hover?.id === a.id}
                      focus={focusId === a.id}
                      onFocused={() => setFocusId(null)}
                      onSelect={() => setSelected({ id: a.id, type: "note" })}
                      onHover={(on) => setHover(on ? { id: a.id, type: "note", part: "text" } : null)}
                      onText={(t) => retype({ id: a.id, type: "note" }, t)}
                      onDelete={() => remove({ id: a.id, type: "note" })}
                    />
                  );
                })}
              </Section>
            </>
          )}
        </aside>
      </div>

      {adding && <AddViewWindow model={adding.model} busy={addBusy} error={error} onAdd={addView} onClose={() => setAdding(null)} />}
      {pop && mode.kind !== "arrowFor" && drawing && (() => {
        const dimLike = pop.type === "dim" || isDiaNote(pop.id);
        const shownNote = pop.type === "note" ? drawing.notes.find((n) => n.id === pop.id) : undefined;
        const shownDim = pop.type === "dim" ? drawing.dims.find((d) => d.id === pop.id) : undefined;
        if (!shownNote && !shownDim) return null;
        // The number alone in its box; the drawing puts the sign (Ø) before it.
        const value = dimLike ? (shownDim?.text ?? shownNote!.text.split("\n")[0].replace(/^Ø/, "")) : null;
        const a = added.find((x) => x.id === pop.id);
        const onHole = a && !a.dia && a.ref?.hole ? drawing.holes.find((x) => x.id === a.ref!.hole) : undefined;
        return (
          <DimNotePopup
            key={pop.id}
            x={pop.x}
            y={pop.y}
            value={value}
            tol={tolOf(pop.id)}
            onTol={(t) => setTol(pop.id, t)}
            words={wordsOf(pop)}
            oneLine={pop.type === "dim"}
            holeD={onHole?.d}
            parts={data?.fitParts ?? []}
            onWords={(t, target) => (target !== undefined ? setWordsAndLink(pop, t, target) : setWords(pop, t))}
            onAddArrow={shownNote && shownNote.kind !== "section" ? () => setMode({ kind: "arrowFor", id: pop.id, back: mode.kind === "idle" ? "idle" : "dim1" }) : undefined}
            onNoArrow={a && !a.dia && shownNote?.leader ? () => setPoints(pop.id, []) : undefined}
            deleteLabel={a || isAddedDim(pop.id) ? "Delete" : "Hide"}
            onDelete={deletePop}
            onDone={() => void closePop()}
          />
        );
      })()}
    </dialog>,
    document.body,
  );
}

function ToolButton({ on, onClick, title, children }: { on: boolean; onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button className={on ? "btn-primary h-8" : "btn h-8"} onClick={onClick} title={title} aria-pressed={on}>
      {children}
    </button>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="text-xs font-semibold uppercase tracking-wide text-white/50">{title}</div>
      {children}
    </div>
  );
}

// One note or dimension in the side list, kept in step with the sheet: hovering either lights
// the other, and a click on the sheet selects the row. An empty field on a dimension shows what
// it measures.
function ItemRow(props: {
  label: string;
  value: string;
  placeholder?: string;
  multiline?: boolean;
  hidden?: boolean;
  edited?: boolean;
  selected: boolean;
  hovered: boolean;
  focus: boolean;
  onFocused: () => void;
  onSelect: () => void;
  onHover: (on: boolean) => void;
  onText: (t: string) => void;
  onToggle?: () => void;
  onRestore?: () => void;
  onDelete?: () => void;
  qa?: boolean;
  onQa?: () => void;
  extra?: React.ReactNode; // more to edit above the words (a fit note's fit and part)
}) {
  const row = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  useEffect(() => {
    const el = row.current;
    const list = el?.closest("aside");
    // Only the list itself scrolls to it: on a phone the list is under the sheet, and the whole window
    // would leave the sheet that was just tapped.
    if (!props.selected || !el || !list || list.scrollHeight <= list.clientHeight) return;
    const [r, l] = [el.getBoundingClientRect(), list.getBoundingClientRect()];
    if (r.top < l.top) list.scrollTop += r.top - l.top;
    else if (r.bottom > l.bottom) list.scrollTop += r.bottom - l.bottom;
  }, [props.selected]);
  useEffect(() => {
    if (!props.focus) return;
    field.current?.focus();
    field.current?.select();
    props.onFocused();
  }, [props.focus, props]);
  const cls = "input w-full text-sm";
  return (
    <div
      ref={row}
      onClick={props.onSelect}
      onMouseEnter={() => props.onHover(true)}
      onMouseLeave={() => props.onHover(false)}
      className={`space-y-1 rounded-md border p-2 ${props.selected ? "border-orange-400/70 bg-orange-400/5" : props.hovered ? "border-sky-400/50" : "border-white/10"} ${props.hidden ? "opacity-50" : ""}`}
    >
      <div className="flex items-center gap-1.5 text-xs">
        <span className="flex-1 font-medium text-white/70">{props.label}</span>
        {props.edited && props.onRestore && (
          <button className="btn py-0.5 text-xs" onClick={props.onRestore} title="Back to the drawing's own words and place">
            Reset
          </button>
        )}
        {props.onQa && (
          <button
            className={`btn py-0.5 text-xs ${props.qa ? "border-amber-400/70 bg-amber-400/15 text-amber-200" : ""}`}
            aria-pressed={!!props.qa}
            onClick={props.onQa}
            title={props.qa ? "Checked at QA: a line of the part's QA checklist" : "Check at QA: add it to the part's QA checklist"}
          >
            {props.qa ? "✓ QA" : "QA"}
          </button>
        )}
        {props.onToggle && (
          <button className="btn py-0.5 text-xs" onClick={props.onToggle}>
            {props.hidden ? "Show" : "Hide"}
          </button>
        )}
        {props.onDelete && (
          <button className="btn py-0.5 text-xs" onClick={props.onDelete}>
            Delete
          </button>
        )}
      </div>
      {props.extra}
      {props.multiline ? (
        <textarea ref={field} value={props.value} placeholder={props.placeholder} onChange={(e) => props.onText(e.target.value)} rows={Math.max(1, props.value.split("\n").length)} className={`${cls} resize-none`} />
      ) : (
        <input ref={field} value={props.value} placeholder={props.placeholder} onChange={(e) => props.onText(e.target.value)} className={`${cls} tabular-nums`} />
      )}
    </div>
  );
}

// The Dimension / Note tool's box (Harel, 2026-12-17), over the point pressed. Top: Fit and Screw,
// each opening its own small menu that puts its words first in the text (a fit names the part or
// item it fits), and Add arrow. Then one line: for a dimension (or a hole's Ø) its tolerance
// buttons, + raising the upper and − lowering the lower limit by 0.05 (Shift: back a step), and
// its number with the tolerance as the drawing shows it; then the text. Enter or Done closes it.
function DimNotePopup(props: {
  x: number;
  y: number;
  value: string | null;
  tol: Tol;
  onTol: (t: Tol) => void;
  words: string;
  oneLine: boolean;
  holeD?: number;
  parts: FitPart[];
  onWords: (t: string, target?: FitTarget | null) => void;
  onAddArrow?: () => void;
  onNoArrow?: () => void;
  deleteLabel: string;
  onDelete: () => void;
  onDone: () => void;
}) {
  const { value, tol, words } = props;
  const [menu, setMenu] = useState<"fit" | "screw" | null>(null);
  const [fit, setFit] = useState<Fit>(DEFAULT_FIT);
  const [target, setTarget] = useState<FitTarget | null>(null);
  // The words Fit or Screw last put first, swapped when another is picked.
  const [head, setHead] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  // A dimension's words stay on its line; a note's go on lines of their own.
  const sep = props.oneLine ? " " : "\n";
  const put = (h: string, link?: FitTarget | null) => {
    const rest = head && words.startsWith(head) ? words.slice(head.length).replace(/^\s+/, "") : words;
    setHead(h);
    props.onWords(rest.trim() ? `${h}${sep}${rest}` : h, link);
  };
  const fitWords = (f: Fit, t: FitTarget) => [`${f} fit for`, t.name, ...(props.holeD != null ? [`Ø${fmt(props.holeD)}`] : [])].join(sep);
  const step = (i: 0 | 1, e: React.MouseEvent) => {
    const d = (e.shiftKey ? -1 : 1) * (i ? -TOL_STEP : TOL_STEP);
    props.onTol(i ? [tol[0], tol[1] + d] : [tol[0] + d, tol[1]]);
  };
  const t = tolParts(tol);
  // Above the point pressed, or below it near the top of the screen; kept on screen.
  const W = Math.min(368, (typeof window !== "undefined" ? window.innerWidth : 400) - 16);
  const left = Math.max(8, Math.min(props.x - W / 2, (typeof window !== "undefined" ? window.innerWidth : 400) - W - 8));
  const above = props.y > 190;
  const chip = (on: boolean) => `${on ? "btn-primary" : "btn"} h-7 px-2.5 text-xs pointer-coarse:h-9`;
  const rows = props.oneLine ? 1 : Math.min(4, Math.max(1, words.split("\n").length));
  return (
    <div
      role="dialog"
      aria-label={value != null ? "Dimension" : "Note"}
      className="absolute z-20 rounded-xl border border-white/15 bg-[#0D111A]/95 p-2 text-white shadow-2xl backdrop-blur"
      style={{ left, width: W, top: above ? props.y - 14 : props.y + 14, transform: above ? "translateY(-100%)" : undefined }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="mb-1.5 flex items-center gap-1">
        <button className={chip(menu === "fit")} onClick={() => setMenu(menu === "fit" ? null : "fit")} aria-expanded={menu === "fit"}>
          Fit
        </button>
        <button className={chip(menu === "screw")} onClick={() => setMenu(menu === "screw" ? null : "screw")} aria-expanded={menu === "screw"}>
          Screw
        </button>
        {props.onAddArrow && (
          <button className={chip(false)} onClick={props.onAddArrow} title="Then click every place this note should point at">
            Add arrow
          </button>
        )}
        {props.onNoArrow && (
          <button className={chip(false)} onClick={props.onNoArrow} title="Take its arrows off">
            No arrow
          </button>
        )}
        <span className="flex-1" />
        <button className="btn h-7 px-2 text-xs text-rose-400 pointer-coarse:h-9" onClick={props.onDelete}>
          {props.deleteLabel}
        </button>
        <button className="btn-primary h-7 px-3 text-xs pointer-coarse:h-9" onClick={props.onDone} title="Enter">
          Done
        </button>
      </div>
      <div className="flex items-stretch gap-1.5">
        {value != null && (
          <>
            <div className="flex shrink-0 flex-col gap-0.5 pointer-coarse:flex-row">
              <button className="btn flex h-[1.0625rem] w-7 items-center justify-center p-0 text-sm leading-none active:scale-[0.98] pointer-coarse:h-9 pointer-coarse:w-9" onClick={(e) => step(0, e)} title="Upper limit +0.05 (Shift: back a step)" aria-label="Upper tolerance +0.05">
                +
              </button>
              <button className="btn flex h-[1.0625rem] w-7 items-center justify-center p-0 text-sm leading-none active:scale-[0.98] pointer-coarse:h-9 pointer-coarse:w-9" onClick={(e) => step(1, e)} title="Lower limit −0.05 (Shift: back a step)" aria-label="Lower tolerance −0.05">
                −
              </button>
            </div>
            <div className="flex shrink-0 items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 tabular-nums">
              <span className="text-sm font-medium">{value}</span>
              {t &&
                ("sym" in t ? (
                  <span className="text-[0.6875rem] text-white/80">{t.sym}</span>
                ) : (
                  <span className="flex flex-col text-[0.625rem] leading-[1.1] text-white/80">
                    <span>{t.up}</span>
                    <span>{t.low}</span>
                  </span>
                ))}
              {t && (
                <button className="press ml-0.5 text-xs text-white/40 hover:text-white" onClick={() => props.onTol([0, 0])} aria-label="Clear the tolerance" title="No tolerance">
                  ✕
                </button>
              )}
            </div>
          </>
        )}
        <textarea
          ref={field}
          autoFocus
          value={words}
          rows={rows}
          onChange={(e) => props.onWords(props.oneLine ? e.target.value.replace(/\n/g, " ") : e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              props.onDone();
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              props.onDone();
            }
          }}
          className="input min-h-9 min-w-0 flex-1 resize-none py-1 text-sm"
          placeholder={value != null ? "Text after it (optional)" : "Note"}
          aria-label={value != null ? "Text after the dimension" : "Note text"}
        />
      </div>
      {menu === "fit" && (
        <div className="absolute inset-x-2 top-10 z-10 space-y-1.5 rounded-lg border border-white/15 bg-[#0D111A] p-2 shadow-xl pointer-coarse:top-12">
          <div className="flex flex-wrap gap-1">
            {FITS.map((f) => (
              <button
                key={f}
                className={chip(fit === f)}
                onClick={() => {
                  setFit(f);
                  if (target) put(fitWords(f, target), target);
                }}
              >
                {f}
              </button>
            ))}
          </div>
          <FitPicker
            parts={props.parts}
            value={target}
            onPick={(tg) => {
              setTarget(tg);
              if (tg) put(fitWords(fit, tg), tg);
              setMenu(null);
              field.current?.focus();
            }}
          />
        </div>
      )}
      {menu === "screw" && (
        <div className="absolute left-2 top-10 z-10 flex gap-1 rounded-lg border border-white/15 bg-[#0D111A] p-1.5 shadow-xl pointer-coarse:top-12">
          {SCREWS.map((sc) => (
            <button
              key={sc}
              className={chip(head === `${sc} tapped`)}
              onClick={() => {
                put(`${sc} tapped`);
                setMenu(null);
                field.current?.focus();
              }}
            >
              {sc} tapped
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
