// A drawing brought up to its part's new geometry (Harel, 2026-12-24): its edits carried over
// (carry.ts), its section, back and isometric views worked out again from the 3D model, its hand ticks
// taken off when the shape changed, and its sizes checked against the model's. Pure.

import type { DrawingEdits } from "@/db/schema";
import { dot, type Body } from "./brep";
import { carryEdits } from "./carry";
import { extraViews, type Extra } from "./extra";
import { movedBody, moveExtra } from "./moved";
import type { Part } from "./read";
import { outlineView, sectionView } from "./section";
import { sizesOff } from "./sizes";

type Mesh = Parameters<typeof outlineView>[0];

// A drawing's rev says which picture of the part (parts.thumbnailRev) it was made from. With a view on
// it still drawn from an older one it ends with STALE, so it isn't the part's own name and every page
// that compares the two calls the drawing out of date.
export const STALE = "~";
export const plainRev = <T extends string | null | undefined>(rev: T): T => (rev?.endsWith(STALE) ? rev.slice(0, -STALE.length) : rev) as T;
const kept = (x: Extra) => x.pic ?? x.sec ?? x.out;
export function revWithViews(rev: string | null, extra: DrawingEdits["extra"]): string | null {
  const own = plainRev(rev);
  return own !== null && (extra ?? []).some((x) => kept(x) && (kept(x)!.rev ?? null) !== own) ? own + STALE : own;
}

// A save from an editor opened before the drawing was brought up to date: its added views are the ones
// from then, so those already made again stay, or a section would be cut where the part used to be.
export function keepNewer(rev: string | null, stored: DrawingEdits["extra"], sent: DrawingEdits): DrawingEdits {
  const own = plainRev(rev);
  const fresh = new Map((stored ?? []).filter((x) => kept(x) && (kept(x)!.rev ?? null) === own).map((x) => [x.key, x]));
  if (!sent.extra?.some((x) => kept(x) && (kept(x)!.rev ?? null) !== own && fresh.has(x.key))) return sent;
  return { ...sent, extra: sent.extra.map((x) => (kept(x) && (kept(x)!.rev ?? null) !== own ? (fresh.get(x.key) ?? x) : x)) };
}

export type Made = { part: Part; body: Body | null; rev: string | null };

export function remake(old: Made, now: Made & { mesh?: Mesh | null }, edits: DrawingEdits): { part: Part; edits: DrawingEdits; rev: string | null } {
  const from = plainRev(old.rev);
  // The same shape: only moved in its Part Studio, or read again by a newer reader.
  const moved = old.body && now.body ? movedBody(old.body, now.body) : null;
  const same = moved !== null || (!old.body && from !== null && from === now.rev);
  const before = moved ? moveExtra(edits.extra, moved) : edits.extra;
  const extra = before?.map((x): Extra => {
    const v = kept(x);
    if (!v) return x;
    // Drawn from this shape already, under its old name.
    if (same && (v.rev ?? null) === from) return { ...x, ...(x.pic ? { pic: { ...x.pic, rev: now.rev } } : x.sec ? { sec: { ...x.sec, rev: now.rev } } : { out: { ...x.out!, rev: now.rev } }) };
    // An angled picture is drawn in the browser: the editor offers it.
    if (!now.mesh || !now.body || x.pic) return x;
    try {
      if (x.sec) return { ...x, sec: { ...sectionView(now.mesh, now.body, x.dir, x.right, moved || !old.body ? x.sec.at : cutAt(old.body, now.body, x)), name: x.sec.name, rev: now.rev } };
      return { ...x, out: { ...outlineView(now.mesh, now.body, x.dir, x.right, x.out!.iso), rev: now.rev } };
    } catch {
      return x; // it no longer cuts the part, or has too many lines: still the old one, and says so
    }
  });
  const carried = carryEdits({ part: old.part, extras: extraViews(old.body, edits.extra) }, { part: now.part, extras: extraViews(now.body, extra) }, { ...edits, ...(extra ? { extra } : {}) }, same);
  // Hand ticks were about the shape as it was.
  if (!same) delete carried.checks;
  const part: Part = { ...now.part };
  delete part.sizesOff;
  if (now.mesh && sizesOff(part, now.mesh)) part.sizesOff = true;
  return { part, edits: carried, rev: revWithViews(now.rev, carried.extra) };
}

// Where a section cuts a changed part: as far as it did from the side of the part that stayed put, or
// from its far side when neither did.
function cutAt(old: Body, now: Body, x: Extra): number {
  const reach = (b: Body) => b.edges.flat().reduce(([lo, hi], p) => ((d) => [Math.min(lo, d), Math.max(hi, d)])(dot(p, x.dir)), [Infinity, -Infinity]);
  const [[a0, a1], [b0, b1]] = [reach(old), reach(now)];
  return Math.abs(a1 - b1) < 0.01 || Math.abs(a0 - b0) < 0.01 ? x.sec!.at : x.sec!.at + b0 - a0;
}
