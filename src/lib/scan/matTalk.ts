// What the page and Scan's mat worker (mat.worker.ts) say to each other.
import type { NoCut } from "./cut";
import type { Fitted } from "./fit";
import type { Pt } from "./maths";
import type { ShapeRow } from "./parts";
import type { Camera } from "./pose";
import type { Shape } from "./shape";
import type { Measured } from "./size";

export type MatAsk =
  | { kind: "look"; id: number; rgba: Uint8ClampedArray; w: number; h: number; fine: boolean } // fine: the close look, kept for the shapes
  | { kind: "index"; rows: ShapeRow[] }
  | { kind: "could"; id: number; only: string[] | null } // which shapes the part last looked at closely could be
  | { kind: "fit"; id: number; meshes: { shape: string; mesh: string }[] } // the ones it asked for: which fits best
  | { kind: "read"; id: number; meshes: { positions: ArrayLike<number>; indices: ArrayLike<number> }[] };

// The part on the mat: `mask`, how much of each pixel of the window (x, y in the frame, k of its pixels to one of the
// frame's) is the part; `at`, its middle on the sheet, and `size`, both in mm.
export type OnMat = {
  mat: "A4" | "A3";
  x: number;
  y: number;
  k: number;
  w: number;
  h: number;
  mask: Float32Array;
  outline: Pt[];
  cutOff: boolean;
  size: [number, number];
  at: [number, number];
  middle: Pt; // the same in the frame
  cam: Camera;
  measured: Measured | null; // only of the close look
};
export type LookSay = { mat: "A4" | "A3" | null; tags: number; why: NoCut["why"] | null; part: OnMat | null };
export type PackedShape = { size: number[]; poses: Shape["poses"]; skin: string; mesh: string };
export type MatSay =
  | ({ kind: "look"; id: number } & LookSay)
  | { kind: "could"; id: number; need: string[] }
  | { kind: "fit"; id: number; fitted: Fitted[] }
  | { kind: "read"; id: number; shape: PackedShape | null }
  | { kind: "failed"; id: number; why: string };
