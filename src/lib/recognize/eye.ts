// What the page and Scan's eye (eye.worker.ts) say to each other.

export const EYE_SIZE = 224; // the model's square picture, px
export const EYE_DIM = 384; // numbers in a look
export const PATCHES = 16; // the picture is read in 16 × 16 patches

export type EyeAsk = { id: number; rgba: Uint8ClampedArray; patches: boolean };
export type EyeSay =
  | { kind: "loading"; share: number }
  | { kind: "ready"; chip: "gpu" | "cpu" }
  | { kind: "failed"; why: string }
  | { kind: "seen"; id: number; vec: Float32Array | null; part: Float32Array | null; ms: number };
