// A robot's wiring as Claude sends it (plan/robot-wiring.md, Harel 2026-12-31): one session lays every
// cable in the finished CAD and writes the instructions; the app shows them. Millimetres, Z up, the robot's
// front at -Y and its left at +X.
export type P3 = [number, number, number];
export type CableKind = "power" | "main" | "can" | "small" | "net" | "usb";

// One length to cut. `mm` is measured along its path, `cut` has the spare in it.
export type CablePiece = { from: string; to: string; mm: number; cut: number; pole?: "+" | "-"; lead?: number; n?: number };
export type Cable = {
  id: string;
  name: string;
  kind: CableKind;
  step: number; // the step it's laid in
  pieces: CablePiece[];
  ch?: number; // PDP channel
  awg?: number;
  breaker?: number;
  motor?: boolean;
  bus?: string; // which CAN line
  volts?: number;
  from?: string;
  to?: string;
};
// look at, look along, and how many millimetres fit across
export type Spot = [P3, P3, number];
export type WiringStep = { t: string; v: Spot; c: string[]; boxes?: string[]; say: string; do: string[]; swing?: string; all?: number };
export const BOX_GROUPS = ["power", "control", "can", "camera"] as const;
export type BoxGroup = (typeof BOX_GROUPS)[number];
// `assumed`: what was guessed about it, shown on it until someone checks the real robot.
export type WiringBox = { name: string; group: BoxGroup; at: P3 | null; assumed?: string; inCad?: boolean };
export type WeightGroup = "wire" | "connector" | "holding" | "box";
// `eachG`: one piece or one metre. `inCad`: the robot's 3D has it, so the Design check weighs it there.
// `battery`: comes out with the battery, which the robot's weight leaves out.
export type WeightRow = { name: string; group: WeightGroup; amount: number; unit: "m" | "pcs"; eachG: number; from: "listed" | "worked out" | "estimate"; inCad?: boolean; battery?: boolean };
export type WiringJoint = { name: string; say?: string; unit: string; kind: "turn" | "slide"; at: P3 | null; axis: P3; from: number; to: number; step: number };

// The lists and the words: sent with the page.
export type WiringData = {
  name: string;
  size: number; // bytes of the 3D file, unzipped
  joints: WiringJoint[];
  notes: [string, string[]][];
  views: [string, P3, P3, number][];
  labels: { t: string; at: P3; c?: string }[];
  ports: { ch: number; at: P3 }[];
  cables: Cable[];
  steps: WiringStep[];
  parts: [string, [string, string | number][]][];
  boxes: WiringBox[];
  weight: WeightRow[];
};
// What only the 3D draws, read by the browser after the page is up. `j`: the joint it bends with, one path
// per stop in `poses`; `r`: the joint it rides on (both count from 1).
export type WiringLines = {
  wires: { c: string; k: CableKind; d: number; p?: "+" | "-"; pts?: P3[]; poses?: P3[][]; j?: number; r?: number }[];
  plugs: { at: P3; dir: P3; k: string; p?: "+" | "-"; c: string }[];
  ties: { at: P3; dir: P3; w: [number, number, number, number][]; c: string[]; on?: P3; up?: P3; r?: number }[];
};
