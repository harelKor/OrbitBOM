// What the MCP edit_drawing tool can do to a drawing (Harel, 2026-12-23: Claude makes the drawings, the
// app's own is the first draft), as edits like the editor's. Pure: the tool loads the drawing, the
// names and, for views, the 3D shape, and saves the answer.

import { DEFAULT_FIT, type Fit } from "@/config/drawings";
import type { DrawingEdits } from "@/db/schema";
import type { Body } from "./brep";
import { drawingChecks, LOOK } from "./checks";
import { confirmLook, settled } from "./look";
import { type Extra, extraViews, type ExtraView } from "./extra";
import { applyEdits, clashes, dimSpot, fmt, layoutFor, measure, noteSpot, sheetToRef, viewXf } from "./layout";
import { type Look, lookView, mainAxes, mainKey, sectionLook } from "./looks";
import type { Part } from "./read";
import type { Dim, Drawing, Pt, Ref, TitleBlock, Tol } from "./types";

export class EditError extends Error {}

export type FitsWhat = { name: string; partId?: string; itemId?: string };
export type NewNote = {
  text?: string;
  holes?: string[]; // hole ids
  diameter?: number; // or every hole of this Ø in the view that has most of them
  fit?: { strength?: Fit; to: FitsWhat };
  clearance?: FitsWhat;
  size?: boolean; // the hole's Ø as a dimension
  tolerance?: Tol;
  words?: string; // after the Ø
};
export type NewDim = { view: string; from: DimPoint; to: DimPoint; dir: "h" | "v" | "a"; tolerance?: Tol; words?: string };
export type DimPoint = { hole: string } | { x: number; y: number };
export type NewView = { look: Look } | { look: "section"; line: "vertical" | "horizontal"; at: number } | { look: "section"; hole: string; line: "vertical" | "horizontal" };
export type Ops = {
  addViews?: NewView[];
  removeViews?: string[];
  setViews?: Record<string, { x?: number; y?: number; scale?: number; turn?: number }>;
  addNotes?: NewNote[];
  addDims?: NewDim[];
  setText?: Record<string, string>;
  setTolerance?: Record<string, Tol>;
  setWords?: Record<string, string>;
  move?: { id: string; right: number; down: number }[];
  hide?: string[];
  show?: string[];
  remove?: string[];
  tick?: string[];
  untick?: string[];
  qa?: string[];
  qaOff?: string[];
};
export type Shape = { mesh: Parameters<typeof lookView>[0]; body: Body; rev: string | null };
export type Input = { part: Part; edits: DrawingEdits; title: TitleBlock; extras: ExtraView[]; machines: string[]; shape?: Shape | null; body?: Body | null; newId: () => string };

const without = <T>(map: Record<string, T> | undefined, id: string) => {
  const rest = { ...map };
  delete rest[id];
  return rest;
};

export function toolEdits(input: Input, ops: Ops): { edits: DrawingEdits; extras: ExtraView[]; did: string[] } {
  const { part, title, newId } = input;
  const edits: DrawingEdits = structuredClone(input.edits);
  let extras = input.extras;
  const did: string[] = [];
  const base = () => layoutFor(part, title, edits, extras);
  const shown = () => applyEdits(base(), edits);

  // On a full sheet a new dimension can only sit where one of the drawing's own notes is: that note
  // moves to free space, unless someone placed it.
  const makeRoom = (id: string) => {
    for (const own of base().notes) {
      if (!own.points?.length || !own.view || edits.shift?.[own.id] || edits.moved?.[own.id]) continue;
      const d = shown();
      const now = d.notes.find((x) => x.id === own.id);
      const on = (x: Drawing) => clashes(x).filter((c) => c.includes(own.id) && c.includes(id)).length;
      if (!now || !on(d)) continue;
      const holes = own.points.flatMap((p) => d.holes.find((h) => h.id === p.hole && h.view === own.view) ?? []);
      const spot = noteSpot({ ...d, notes: d.notes.filter((x) => x.id !== own.id) }, own.view, holes, now.text);
      edits.shift = { ...edits.shift, [own.id]: [spot.at[0] - own.at[0], spot.at[1] - own.at[1]] };
      did.push(`moved ${own.id} to make room`);
    }
  };

  // Views first: notes and sizes go round them.
  for (const key of ops.removeViews ?? []) {
    if (!edits.extra?.some((x) => x.key === key)) throw new EditError(`"${key}" isn't an added view. Only added views can be removed.`);
    edits.extra = edits.extra.filter((x) => x.key !== key);
    edits.views = without(edits.views, key);
    edits.dims = edits.dims?.filter((d) => d.a.v !== key && d.b.v !== key);
    edits.added = edits.added?.filter((a) => a.ref?.v !== key);
    extras = extras.filter((x) => x.key !== key);
    did.push(`removed view ${key}`);
  }
  if (ops.addViews?.length) {
    const axes = mainAxes(part);
    if (!axes) throw new EditError("This drawing was made before views kept their directions. Make it again with create_drawings first.");
    if (!input.shape) throw new EditError("Views are worked out from the 3D model, and it doesn't have this part as it is now. Update BOM with Update 3D views on, then try again.");
    const { mesh, body, rev } = input.shape;
    for (const a of ops.addViews) {
      let x: Extra;
      try {
        if (a.look !== "section") x = lookView(mesh, body, axes, a.look, rev, edits.extra);
        else {
          let at = "at" in a ? a.at : 0;
          if ("hole" in a) {
            const main = part.kind === "plate" || part.kind === "block" ? part.front : part.kind === "square-tube" ? part.long[0] : part.side;
            const h = main.holes.find((q) => q.faceId === a.hole);
            if (!h) throw new EditError(`A section goes through a hole of the main view (${mainKey(part)}); ${a.hole} isn't one. Give at_mm instead.`);
            at = h.at[a.line === "vertical" ? 0 : 1];
          }
          x = sectionLook(mesh, body, axes, a.line, at, rev, edits.extra);
        }
      } catch (err) {
        throw new EditError((err as Error).message);
      }
      edits.extra = [...(edits.extra ?? []), x];
      extras = [...extras, ...extraViews(body, [x])];
      did.push(`added view ${x.key}`);
    }
  }
  for (const [key, to] of Object.entries(ops.setViews ?? {})) {
    const v = base().views.find((x) => x.key === key);
    if (!v) throw new EditError(`No view "${key}". Views: ${base().views.map((x) => x.key).join(", ")}.`);
    const turn = to.turn ?? v.r;
    edits.views = { ...edits.views, [key]: { cx: to.x ?? v.x + (v.w * v.s) / 2, cy: to.y ?? v.y + (v.h * v.s) / 2, s: to.scale ?? v.s, ...(turn ? { r: turn } : {}) } };
    did.push(`placed view ${key}`);
  }

  // Taken off and changed.
  const known = () => {
    const d = base();
    return new Set([...d.notes.map((n) => n.id), ...d.dims.map((x) => x.id), ...(edits.added ?? []).map((a) => a.id), ...(edits.dims ?? []).map((m) => m.id)]);
  };
  const check = (id: string) => {
    if (!known().has(id)) throw new EditError(`Nothing on this drawing is called "${id}". get_drawing lists the notes and dimensions.`);
  };
  const isAdded = (id: string) => !!edits.added?.some((a) => a.id === id) || !!edits.dims?.some((m) => m.id === id);
  for (const id of ops.remove ?? []) {
    if (!isAdded(id)) throw new EditError(`"${id}" is the drawing's own: hide it instead of removing it.`);
    edits.added = edits.added?.filter((a) => a.id !== id);
    edits.dims = edits.dims?.filter((m) => m.id !== id);
    for (const k of ["points", "tol", "after"] as const) if (edits[k]) (edits as Record<string, unknown>)[k] = without(edits[k] as Record<string, unknown>, id);
    for (const k of ["qa", "qaOff"] as const) if (edits[k]) edits[k] = edits[k].filter((q) => q !== id);
    did.push(`removed ${id}`);
  }
  const hidden = new Set(edits.hidden ?? []);
  for (const id of ops.hide ?? []) {
    check(id);
    hidden.add(id);
    did.push(`hid ${id}`);
  }
  for (const id of ops.show ?? []) {
    hidden.delete(id);
    did.push(`showed ${id}`);
  }
  for (const [id, text] of Object.entries(ops.setText ?? {})) {
    check(id);
    const a = edits.added?.find((x) => x.id === id);
    const m = edits.dims?.find((x) => x.id === id);
    if (a) a.text = text;
    else if (m) m.text = text;
    else edits.text = { ...edits.text, [id]: text };
    did.push(`retyped ${id}`);
  }

  // New notes, each in free space with an arrow to every hole it's about.
  for (const n of ops.addNotes ?? []) {
    edits.hidden = [...hidden];
    const d = shown();
    const holes = holesFor(d, n);
    if ((n.fit || n.clearance || n.size) && !holes.length) throw new EditError("A fit, clearance or size note needs its holes (holes or hole_diameter_mm).");
    const id = newId();
    const view = holes[0]?.view;
    // One note says what several holes alike are, once (Harel, 2026-12-23).
    const times = holes.length > 1 ? `${holes.length}× ` : "";
    const what = n.fit?.to ?? n.clearance;
    const text = n.size ? "" : what ? `${times}${n.fit ? `${n.fit.strength ?? DEFAULT_FIT} fit for` : "clearance for"}\n${what.name}\nØ${fmt(holes[0].d)}${fromBack(part, holes) ? ", from the back" : ""}${n.text?.trim() ? `\n${n.text.trim()}` : ""}` : `${/^\d+\s*[x×]/i.test(n.text ?? "") ? "" : times}${n.text?.trim() ?? ""}`;
    if (!n.size && !text.trim()) throw new EditError("A note needs text, or a fit, clearance or size.");
    // The drawing's own notes on just these holes say the same thing or something else now wrong.
    const ids = new Set(holes.map((h) => h.id));
    if (holes.length)
      for (const own of base().notes) {
        const on = own.points?.map((p) => p.hole!) ?? [];
        if (!on.length || hidden.has(own.id) || !on.every((h) => ids.has(h)) || !(what || n.size || own.kind === "bore")) continue;
        hidden.add(own.id);
        did.push(`hid ${own.id} (${JSON.stringify(own.text)}), replaced by the new note`);
      }
    edits.hidden = [...hidden];
    const now = shown();
    const words = n.size ? `${times}Ø${fmt(holes[0].d)}${n.words ? `\n${n.words}` : ""}` : text;
    const link = what && (what.partId ?? what.itemId) ? { fitTargetName: what.name, ...(what.partId ? { fitPartId: what.partId } : { fitInventoryItemId: what.itemId }) } : {};
    if (!view) {
      const taken = now.notes.length;
      edits.added = [...(edits.added ?? []), { id, text, at: [15, 20 + ((8 * taken) % 80)], ...link }];
    } else {
      const spot = noteSpot(now, view, holes, words);
      const ref = (h: Drawing["holes"][number]): Ref => (n.size ? sheetToRef(now, spot.at, { view, hole: h.id })! : sheetToRef(now, h.at, { view, hole: h.id, centre: true })!);
      const tip: Pt = holes[0].at;
      const first = ref(holes[0]);
      const from = n.size ? edgePoint(holes[0], first.ang!) : tip;
      edits.added = [...(edits.added ?? []), { id, text, at: spot.at, leader: from, ref: first, off: [spot.at[0] - from[0], spot.at[1] - from[1]], ...(n.size ? { dia: true } : {}), ...link }];
      if (holes.length > 1) edits.points = { ...edits.points, [id]: holes.slice(1).map(ref) };
    }
    if (n.tolerance) edits.tol = { ...edits.tol, [id]: n.tolerance };
    if (n.size && n.words) edits.after = { ...edits.after, [id]: n.words };
    // A fit goes to QA by itself when it's linked; one that only has a name is marked.
    if (n.fit && !("fitTargetName" in link)) edits.qa = [...(edits.qa ?? []), id];
    did.push(`added note ${id}`);
  }
  edits.hidden = [...hidden];

  for (const m of ops.addDims ?? []) {
    const d = shown();
    const v = d.views.find((x) => x.key === m.view);
    if (!v) throw new EditError(`No view "${m.view}". Views: ${d.views.map((x) => x.key).join(", ")}.`);
    if (extras.some((x) => x.key === m.view && (x.view.iso || x.href))) throw new EditError(`${m.view} is seen at an angle, so nothing on it is a true size. Dimension another view.`);
    const [a, b] = [pointOn(d, m.view, m.from), pointOn(d, m.view, m.to)];
    const size = measure(d, m.view, a.at, b.at, m.dir);
    if (size < 0.01) throw new EditError(`Those two points are 0 mm apart ${m.dir === "h" ? "across" : m.dir === "v" ? "up" : ""} on ${m.view}. Check the direction.`);
    const id = newId();
    const off = dimSpot(d, { a: a.at, b: b.at, dir: m.dir, text: fmt(size), ...(m.tolerance ? { tol: m.tolerance } : {}), ...(m.words ? { after: m.words } : {}) }, m.view);
    edits.dims = [...(edits.dims ?? []), { id, a: a.ref, b: b.ref, dir: m.dir, off }];
    if (m.tolerance) edits.tol = { ...edits.tol, [id]: m.tolerance };
    if (m.words) edits.after = { ...edits.after, [id]: m.words };
    did.push(`added dimension ${id}: ${fmt(size)}`);
    makeRoom(id);
  }

  // A tolerance or trailing words are a size's: a dimension's or a Ø note's.
  const sized = (id: string) => shown().dims.some((x) => x.id === id) || !!edits.added?.find((a) => a.id === id)?.dia;
  for (const [id, tol] of Object.entries(ops.setTolerance ?? {})) {
    if (!sized(id)) throw new EditError(`"${id}" isn't a dimension that shows. get_drawing lists them.`);
    edits.tol = { ...edits.tol, [id]: tol };
    did.push(`tolerance on ${id}`);
  }
  for (const [id, words] of Object.entries(ops.setWords ?? {})) {
    if (!sized(id)) throw new EditError(`"${id}" isn't a dimension that shows. get_drawing lists them.`);
    edits.after = words.trim() ? { ...edits.after, [id]: words } : without(edits.after, id);
    did.push(`words after ${id}`);
  }

  for (const { id, right, down } of ops.move ?? []) {
    const d = shown();
    const item: { view?: string } | undefined = d.notes.find((x) => x.id === id) ?? d.dims.find((x) => x.id === id);
    if (!item) throw new EditError(`"${id}" isn't showing on this drawing. get_drawing lists the notes and dimensions.`);
    // Kept in its view's own unturned frame, so a turned view's moves are turned back.
    const v = d.views.find((x) => x.key === item.view);
    const by: Pt = v ? viewXf(v).unvec([right, down]) : [right, down];
    const a = edits.added?.find((x) => x.id === id);
    const m = edits.dims?.find((x) => x.id === id);
    if (a) {
      a.at = [a.at[0] + by[0], a.at[1] + by[1]];
      if (a.off) a.off = [a.off[0] + by[0], a.off[1] + by[1]];
    } else if (m) moveDim(m, d.dims.find((x) => x.id === id)!, by);
    else {
      const s = edits.shift?.[id] ?? [0, 0];
      edits.shift = { ...edits.shift, [id]: [s[0] + by[0], s[1] + by[1]] };
    }
    did.push(`moved ${id}`);
  }

  // The checklist's hand-ticked lines and what QA checks.
  const lines = drawingChecks(part, edits, input.machines, extras);
  const ticks = new Set(edits.checks ?? []);
  let looked = false; // every size and note the new shape put in doubt, confirmed
  for (const id of ops.tick ?? []) {
    if (!lines.some((c) => c.id === id)) throw new EditError(`No checklist line "${id}". Lines: ${lines.map((c) => c.id).join(", ")}.`);
    if (id === LOOK) looked = true;
    else ticks.add(id);
    did.push(`ticked ${id}`);
  }
  for (const id of ops.untick ?? []) {
    ticks.delete(id);
    did.push(`unticked ${id}`);
  }
  if (ops.tick?.length || ops.untick?.length) edits.checks = [...ticks];
  for (const [on, ids] of [[true, ops.qa ?? []], [false, ops.qaOff ?? []]] as const)
    for (const id of ids) {
      check(id);
      const rest = (list?: string[]) => (list ?? []).filter((x) => x !== id);
      edits.qa = on ? [...rest(edits.qa), id] : rest(edits.qa);
      edits.qaOff = on ? rest(edits.qaOff) : [...rest(edits.qaOff), id];
      did.push(`${on ? "sent" : "took"} ${id} ${on ? "to" : "off"} QA`);
    }
  return { edits: looked ? confirmLook(edits) : settled(input.edits, edits), extras, did };
}

// Whether every one of these holes opens only on the back, which its note then says.
const fromBack = (part: Part, holes: Drawing["holes"]) => part.kind === "plate" && holes.every((h) => h.view === "front" && part.front.holes.some((x) => x.faceId === h.id && x.back));

const edgePoint = (h: { at: Pt; r: number }, ang: number): Pt => [h.at[0] + Math.cos(ang) * h.r, h.at[1] + Math.sin(ang) * h.r];

function holesFor(d: Drawing, n: NewNote): Drawing["holes"] {
  const real = d.holes.filter((h) => !h.circle || n.size);
  if (n.holes?.length) {
    // One note's arrows stay on one view: the first that shows them all.
    const views = d.views.map((v) => n.holes!.map((id) => real.find((h) => h.id === id && h.view === v.key)));
    const all = views.find((list) => list.every(Boolean));
    if (!all) {
      const missing = n.holes.filter((id) => !real.some((h) => h.id === id));
      throw new EditError(missing.length ? `No hole ${missing.join(", ")} on this drawing. get_drawing lists its holes.` : "Those holes aren't all on one view. Make a note for each view.");
    }
    const list = all as Drawing["holes"];
    if ((n.fit || n.clearance || n.size) && list.some((h) => Math.abs(h.d - list[0].d) > 0.05)) throw new EditError("Those holes aren't the same size. Make a note for each size.");
    return list;
  }
  if (n.diameter == null) return [];
  const same = real.filter((h) => Math.abs(h.d - n.diameter!) <= 0.05);
  if (!same.length) throw new EditError(`No Ø${n.diameter} hole on this drawing. get_drawing lists its holes.`);
  const by = d.views.map((v) => same.filter((h) => h.view === v.key));
  return by.reduce((a, b) => (b.length > a.length ? b : a));
}

// A dimension's end: a hole's centre, or the drawn corner nearest the point given (within 1 mm of
// the part), so its size is always the part's own.
function pointOn(d: Drawing, view: string, p: DimPoint): { at: Pt; ref: Ref } {
  const v = d.views.find((x) => x.key === view)!;
  if ("hole" in p) {
    const h = d.holes.find((x) => x.id === p.hole && x.view === view);
    if (!h) throw new EditError(`${p.hole} isn't on ${view}. get_drawing says which view each hole is on.`);
    return { at: h.at, ref: sheetToRef(d, h.at, { view, hole: h.id, centre: true })! };
  }
  const at: Pt = [v.x + p.x * v.s, v.y + (v.h - p.y) * v.s];
  const near = d.snaps
    .filter((s) => s.view === view)
    .map((s) => ({ s, far: Math.hypot(s.at[0] - at[0], s.at[1] - at[1]) / v.s }))
    .sort((a, b) => a.far - b.far);
  if (!near.length || near[0].far > 1) {
    const say = near.slice(0, 4).map(({ s }) => `(${fmt((s.at[0] - v.x) / v.s)}, ${fmt(v.h - (s.at[1] - v.y) / v.s)})`);
    throw new EditError(`Nothing is drawn at (${p.x}, ${p.y}) on ${view}.${say.length ? ` Nearest corners: ${say.join(", ")}.` : ""}`);
  }
  return { at: near[0].s.at, ref: sheetToRef(d, near[0].s.at, { view })! };
}

function moveDim(m: NonNullable<DrawingEdits["dims"]>[number], d: Dim, by: Pt) {
  if (m.dir === "a") {
    const [ux, uy] = [d.b[0] - d.a[0], d.b[1] - d.a[1]];
    let l = Math.hypot(ux, uy) || 1;
    if (ux < -1e-9 || (Math.abs(ux) <= 1e-9 && uy > 0)) l = -l; // as dimFrame reads it
    m.off += (-by[0] * uy + by[1] * ux) / l;
    m.tx = (m.tx ?? 0) + (by[0] * ux + by[1] * uy) / l;
    return;
  }
  const [across, along] = m.dir === "h" ? [by[1], by[0]] : [by[0], by[1]];
  m.off += across;
  if (along) m.tx = (m.tx ?? 0) + along;
}
