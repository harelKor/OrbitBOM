// What kind of part the camera sees: a gear, a belt, a compliant wheel (Harel, 2026-12-28: Scan must check
// what a part is before it looks for one like it). Read straight off the eye's looks, which Scan already
// has, so it costs no download and no time. Pure maths; the numbers are in kindWeights.ts.
//
// Measured (how often its first answer is right): shop pictures of products it never saw 82% (n 591),
// drawn shop photos 90% (n 1056), real photos off the web 63%, among its first three 86% (n 43).
// Its mix-ups are gear / bevel gear / sprocket and motor / electronics, and those stay in one group, so
// trust `group` first (when it named one on those real photos it was right 29 times of 29) and let the teeth, the words or the shelf settle the kind.
import { EYE_DIM } from "./eye";
import { KIND_BIAS, KIND_MEAN, KIND_MEAN_SCALE, KIND_ROWS, KIND_SCALE } from "./kindWeights";

// The order is the weights' own.
export const KINDS = ["gear", "bevel gear", "sprocket", "pulley", "belt", "chain", "compliant", "stealth", "flex", "star", "omni", "mecanum", "colson", "traction", "pneumatic", "sushi", "silicone tube", "bearing", "motor", "gearbox", "electronics", "wiring", "tube", "fastener", "spacer", "hub", "tool", "other"] as const;
export type Kind = (typeof KINDS)[number];
export type Group = "toothed" | "wheel" | "belt" | "chain" | "round" | "electrical" | "other"; // toothed: gear, bevel gear, sprocket, pulley
export type KindSay = {
  kind: Kind | null; // null: it can't say; use `next` only to order a list
  sure: number; // 0..1: right about this often, going by its worst kind of test picture
  group: Group | null; // "wheel" when it's surely a wheel but not which type; else the kind's own group
  groupSure: number;
  next: { kind: Kind; p: number }[]; // the likeliest few, best first, p adding up to at most 1
};

const GROUPS: Record<Group, readonly Kind[]> = {
  toothed: ["gear", "bevel gear", "sprocket", "pulley"],
  wheel: ["compliant", "stealth", "flex", "star", "omni", "mecanum", "colson", "traction", "pneumatic", "sushi", "silicone tube"],
  belt: ["belt"],
  chain: ["chain"],
  round: ["bearing", "spacer", "hub"],
  electrical: ["motor", "gearbox", "electronics", "wiring"],
  other: ["tube", "fastener", "tool", "other"],
};
const OF = new Map((Object.entries(GROUPS) as [Group, readonly Kind[]][]).flatMap(([g, list]) => list.map((k) => [k, g] as const)));
export const groupOf = (kind: Kind): Group => OF.get(kind)!;

// What a score has been worth on the test pictures: [score, how often right]. Real photos drag the kind's
// down: a gear was called a sprocket at 0.94.
const KIND_WORTH = [[0, 0], [0.3, 0.2], [0.45, 0.42], [0.6, 0.6], [0.75, 0.7], [0.93, 0.8], [0.97, 0.88], [1, 0.95]];
const GROUP_WORTH = [[0, 0], [0.3, 0.2], [0.45, 0.45], [0.6, 0.65], [0.75, 0.85], [0.85, 0.95], [1, 0.99]];
const KIND_FROM = 0.88; // at 0.7 a firm kind was right on 14 of 19 real photos
const GROUP_FROM = 0.8;
const worth = (table: number[][], p: number) => {
  const i = Math.max(1, table.findIndex(([at]) => p <= at));
  const [a, x] = table[i - 1];
  const [b, y] = table[i];
  return x + ((y - x) * (p - a)) / (b - a);
};

const signed = (text: string) => Int8Array.from(atob(text), (c) => c.charCodeAt(0));
let kept: { rows: Int8Array; mean: Float32Array } | null = null;
const weights = () => (kept ??= { rows: signed(KIND_ROWS), mean: Float32Array.from(signed(KIND_MEAN), (v) => v * KIND_MEAN_SCALE) });

function chances(look: Float32Array): number[] {
  const { rows, mean } = weights();
  const v = new Float32Array(EYE_DIM);
  let long = 0;
  for (let i = 0; i < EYE_DIM; i++) {
    v[i] = look[i] - mean[i];
    long += v[i] * v[i];
  }
  long = Math.sqrt(long) || 1;
  const score = KINDS.map((_, k) => {
    let s = 0;
    for (let i = 0; i < EYE_DIM; i++) s += v[i] * rows[k * EYE_DIM + i];
    return (s / long) * KIND_SCALE[k] + KIND_BIAS[k];
  });
  const top = Math.max(...score);
  const e = score.map((s) => Math.exp(s - top));
  const all = e.reduce((n, x) => n + x, 0);
  return e.map((x) => x / all);
}

// Several looks of one part (the last frames, raw and on white) together. Looks are the eye's own: 384
// numbers, length 1.
export function kindOf(looks: Float32Array | Float32Array[]): KindSay {
  const list = (Array.isArray(looks) ? looks : [looks]).filter((l) => l.length === EYE_DIM && l.some((x) => x !== 0));
  if (!list.length) return { kind: null, sure: 0, group: null, groupSure: 0, next: [] };
  const p = KINDS.map(() => 0);
  for (const l of list) chances(l).forEach((x, k) => (p[k] += x / list.length));
  const next = KINDS.map((kind, k) => ({ kind, p: p[k] })).sort((a, b) => b.p - a.p);
  const groups = (Object.keys(GROUPS) as Group[]).map((group) => ({ group, p: next.reduce((n, x) => n + (groupOf(x.kind) === group ? x.p : 0), 0) }));
  const best = groups.reduce((a, b) => (b.p > a.p ? b : a));
  const sure = worth(KIND_WORTH, Math.min(1, next[0].p));
  const groupSure = worth(GROUP_WORTH, Math.min(1, best.p));
  const firm = sure >= KIND_FROM && groupOf(next[0].kind) === best.group;
  return { kind: firm ? next[0].kind : null, sure, group: groupSure >= GROUP_FROM ? best.group : null, groupSure, next: next.slice(0, 5).filter((x) => x.p > 0.02) };
}

const CATEGORY: Partial<Record<Kind, { category: string; type?: string }>> = {
  gear: { category: "gears" },
  "bevel gear": { category: "gears" },
  sprocket: { category: "sprockets" },
  pulley: { category: "pulleys" },
  belt: { category: "belts" },
  chain: { category: "chain" },
  compliant: { category: "wheels", type: "Compliant" },
  stealth: { category: "wheels", type: "Stealth" },
  flex: { category: "wheels", type: "Flex" },
  star: { category: "wheels", type: "Star" },
  omni: { category: "wheels", type: "Omni" },
  mecanum: { category: "wheels", type: "Mecanum" },
  colson: { category: "wheels", type: "Colson" },
  traction: { category: "wheels", type: "Traction" },
  pneumatic: { category: "wheels", type: "Pneumatic" },
  sushi: { category: "wheels", type: "Sushi" },
  "silicone tube": { category: "wheels", type: "Silicone tubing" },
  bearing: { category: "bearings" },
  motor: { category: "motors" },
  gearbox: { category: "gearboxes" },
  wiring: { category: "wiring" },
  fastener: { category: "fasteners" },
  hub: { category: "hubs-adapters" },
};
// The inventory category (and wheel type) a kind means; null: several could be.
export const categoryOf = (kind: Kind): { category: string; type?: string } | null => CATEGORY[kind] ?? null;
