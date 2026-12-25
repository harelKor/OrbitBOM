// A drawing, laid out on its sheet (mm, y down), ready for svg.ts. Notes and dimensions carry
// stable ids so the drawing editor can hide, change or move them later.

import type { Part } from "./read";

export type Pt = [number, number];
export type Stroke = "visible" | "thin" | "center";
export type Line = { pts: Pt[]; stroke: Stroke; view?: string };
// A dimension between a and b, its line drawn at y = at (horizontal), x = at (vertical), or `at`
// mm to the side of the a→b line (aligned: a slanted edge, or two slanted parallel lines). `tx`
// slides its text along the line from where it would sit (dragged aside, as in Onshape).
// `added`: placed by a member with the editor's Dimension tool (not made by the drawing).
export type DimDir = "h" | "v" | "a";
// `u` (aligned only): the direction it measures along when that isn't a→b, as a horizontal or
// vertical dimension of a rotated view does. `view`: the view it belongs to (it turns with it).
// `tol`: its tolerance, drawn small after the number as Onshape does; `after`: words after it.
export type Dim = { id: string; a: Pt; b: Pt; at: number; dir: DimDir; text: string; tx?: number; added?: boolean; u?: Pt; view?: string; tol?: Tol; after?: string };
// A tolerance in mm: how far over and under the size may be (+0.05 / -0.10 is [0.05, -0.1]).
export type Tol = [number, number];
// "dia": a hole's diameter dimension, a leader to its edge reading Ø<d> (Onshape draws them so).
// "section": the name under a section view.
export type NoteKind = "tap" | "fit" | "bore" | "tool" | "size" | "dia" | "section" | "custom";
// What a fit note fits: a BOM part or an inventory item, shown by name on the note's line.
export type NoteLink = { partId?: string; itemId?: string; name: string };
// `tol`: a tolerance drawn after its first line (a Ø note's size). `more`: where its other arrows
// point, one note for every hole of a kind (Harel, 2026-12-23). `points`: the same places on the
// part, for the editor to add to (`more` follows them).
export type Note = { id: string; kind: NoteKind; text: string; at: Pt; leader?: Pt; more?: Pt[]; points?: Ref[]; link?: NoteLink; added?: boolean; view?: string; tol?: Tol };

// A point on one view, in that view's own millimetres (origin bottom left, y up), so it stays on
// the same spot of the part when the drawing is laid out again at another scale. `hole` (a hole's
// face id) puts it on that hole's centre wherever the hole is now, or with `ang` (radians, sheet
// axes) on its edge there.
export type Ref = { v: string; p: Pt; hole?: string; ang?: number };

// One view as placed on the sheet: `key` names it ("front", "side", "end", "long0"…), x / y its
// top-left corner before it's turned, s its scale, w / h its size in the view's own mm, r how far
// it's turned about its centre (degrees, clockwise on the sheet).
// `href`: an added angled view, a picture filling its box (no lines of its own).
export type PlacedView = { key: string; x: number; y: number; s: number; w: number; h: number; r?: number; href?: string };

// The BOM block, bottom right, filled by the caller from the part's BOM row. The name is the
// part's number too.
export type TitleBlock = {
  name: string;
  material?: string;
  // The material is an inventory item (the stock it's made from): the block then shows that one
  // Stock line instead of Material and Stock saying the same thing (Harel, 2026-12-17).
  stocked?: boolean;
  processes?: string[];
  quantity?: number;
  system?: string;
  robot?: string;
  revision?: string;
  date?: string;
};

export type Drawing = {
  kind: Part["kind"];
  sheet: { w: number; h: number };
  lines: Line[];
  dims: Dim[];
  notes: Note[];
  title: TitleBlock;
  stock: string; // e.g. "6.7 mm plate"
  views: PlacedView[];
  // Every hole drawn, sheet mm, for the editor; `circle`: a round outline that isn't a hole (a
  // shaft's end, a boss), its rim still picked for its Ø (Harel, 2026-12-19).
  holes: { id: string; view: string; at: Pt; r: number; d: number; circle?: true }[];
  // What the editor's Dimension tool snaps to: corners and line ends, hole centres, straight edges.
  snaps: { at: Pt; view: string; kind: "vertex" | "center" }[];
  edges: { a: Pt; b: Pt; view: string }[];
  image?: { href: string; x: number; y: number; w: number; h: number }; // the part's 3D thumbnail
  letters?: { at: Pt; text: string; view: string }[]; // at the ends of a section's cutting line
  warning?: string; // printed over the sheet's frame, for whoever cuts from it
  // Laid out with each view's lines, holes, notes and dimensions turned with it (turnViews).
  // Before that they sit unturned around the view's centre, where edits are applied.
  turned?: boolean;
};
