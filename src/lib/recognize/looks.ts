// Which of our items is in front of the camera, worked out on the device (Harel, 2026-12-27). Every
// item has looks: numbers Scan's eye (eye.worker.ts) read off its picture, and off the photos of
// scans people took it from ("learned"). The camera's own looks are compared with all of them, the last few
// frames together. Pure maths, no pictures.
//
// Measured on 249 WCP parts (many near-identical gears) on simulated shop photos: with the shop picture
// alone the right one came first 60% of the time and was among six 90%; after one or two learned
// scans, first 88% and among three 98%.
import { EYE_DIM } from "./eye";

export type Look = Float32Array;
export type ItemLooks = { itemId: string; picture: string | null; looks: string; learned: string[] };
export type Match = { itemId: string; score: number };

export const VIEWS = 3; // a picture is read straight, tilted and upside down
export const MAX_LEARNED = 12; // scans kept per item, the newest
export const FRAMES = 6; // camera looks counted together
const MIN_SCORE = 0.44; // under it, it isn't one of ours
const ALONE = 0.06; // this far ahead of the next, it's that one (1 wrong in 50 on the test photos)
const NEAR = 0.11; // no further than this behind the best to be offered beside it
export const MAX_MATCHES = 6;

const dot = (a: Look, b: Look) => {
  let s = 0;
  for (let i = 0; i < EYE_DIM; i++) s += a[i] * b[i];
  return s;
};
const unit = (v: Look): Look => {
  const s = Math.sqrt(dot(v, v)) || 1;
  return v.map((x) => x / s);
};

// Stored a byte a number: 512 letters a look.
export function packLooks(looks: Look[]): string {
  const bytes = new Uint8Array(looks.length * EYE_DIM);
  looks.forEach((v, n) => {
    let top = 1e-6;
    for (const x of v) top = Math.max(top, Math.abs(x));
    for (let i = 0; i < EYE_DIM; i++) bytes[n * EYE_DIM + i] = Math.round((v[i] / top) * 127) + 128;
  });
  let s = "";
  for (let i = 0; i < bytes.length; i += 4096) s += String.fromCharCode(...bytes.subarray(i, i + 4096));
  return btoa(s);
}
export function unpackLooks(packed: string): Look[] {
  const s = atob(packed);
  return Array.from({ length: Math.floor(s.length / EYE_DIM) }, (_, n) => {
    const v = new Float32Array(EYE_DIM);
    for (let i = 0; i < EYE_DIM; i++) v[i] = s.charCodeAt(n * EYE_DIM + i) - 128;
    return unit(v);
  });
}
// What a member's browser sends is a whole number of looks, no more than `most`.
export const goodLooks = (packed: unknown, most: number): packed is string => {
  if (typeof packed !== "string" || packed.length > most * EYE_DIM * 1.4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(packed)) return false;
  const bytes = (packed.length / 4) * 3 - (packed.endsWith("==") ? 2 : packed.endsWith("=") ? 1 : 0);
  return bytes >= EYE_DIM && bytes % EYE_DIM === 0 && bytes <= most * EYE_DIM;
};

// The shelf as the matcher holds it. What every picture has in common (a part on white) is taken
// off first, so it's the differences that are compared.
export function shelfOf(rows: ItemLooks[]) {
  const all = rows.map((r) => ({ id: r.itemId, own: unpackLooks(r.looks), learned: r.learned.flatMap(unpackLooks) }));
  const mean = new Float32Array(EYE_DIM);
  let n = 0;
  for (const r of all) {
    if (!r.own[0]) continue;
    r.own[0].forEach((x, i) => (mean[i] += x));
    n++;
  }
  // With a handful of items the common part is the items themselves: left in, and since everything then
  // looks alike, that much is taken off the likeness instead.
  const enough = n >= 20;
  if (enough) mean.forEach((x, i) => (mean[i] = x / n));
  else mean.fill(0);
  const alike = enough ? 0 : 0.17;
  const centred = (v: Look) => unit(v.map((x, i) => x - mean[i]));
  const items = all.map((r) => ({ id: r.id, looks: [...r.own, ...r.learned].map(centred) })).filter((r) => r.looks.length);
  return {
    size: items.length,
    // One camera look against every item: its best likeness to each.
    compare: (v: Look): Float32Array => {
      const c = centred(v);
      return Float32Array.from(items, (r) => r.looks.reduce((m, l) => Math.max(m, dot(l, c)), -1) - alike);
    },
    ids: items.map((r) => r.id),
  };
}
export type Shelf = ReturnType<typeof shelfOf>;

export type Verdict = { best: Match[]; alone: boolean }; // best first; `alone`: surely the first one
// The last frames together. `only` keeps the items the live tooth count allows.
export function judge(ids: string[], frames: Float32Array[], only?: (id: string) => boolean): Verdict {
  const sum: Match[] = [];
  ids.forEach((itemId, i) => {
    if (only && !only(itemId)) return;
    let s = 0;
    for (const f of frames) s += f[i];
    sum.push({ itemId, score: s / Math.max(1, frames.length) });
  });
  sum.sort((a, b) => b.score - a.score);
  if (!sum.length || !frames.length || sum[0].score < MIN_SCORE) return { best: [], alone: false };
  const best = sum.filter((m) => m.score >= sum[0].score - NEAR).slice(0, MAX_MATCHES);
  return { best, alone: !sum[1] || sum[0].score - sum[1].score >= ALONE };
}

// How sure, for the screen: 0..1, from "barely ours" to "it's that one".
export const sureness = (v: Verdict): number => {
  if (!v.best.length) return 0;
  const lead = v.best[1] ? v.best[0].score - v.best[1].score : ALONE;
  return Math.min(1, Math.max(0.05, 0.55 * Math.min(1, (v.best[0].score - MIN_SCORE) / 0.25) + 0.45 * Math.min(1, lead / ALONE)));
};
