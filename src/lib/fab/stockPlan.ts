// Which pieces a batch takes off the shelf and what is left of them (plan/batch-stock-moves.md,
// Harel 2026-12-24). Pure: the server sends sizes (api/groups/[groupId]/stock) and the browser
// nests, so the small server never does. A suggestion only: the member can pick and type over it.

import { MIN_BAR_OFFCUT, MIN_OFFCUT, PLATE_GAP, PLATE_MARGIN, SAW_KERF } from "@/config/rawStock";
import type { PieceRow } from "@/lib/inventory/stock";
import type { CutFor } from "@/db/schema";
import { batchCut, type BatchCut } from "@/lib/fab";
import type { StatusInput } from "@/lib/status";
import { atMachine } from "./batchRun";
import { cutLengths, nestParts, type NestPart } from "./layout";

export type StockKind = "plate" | "length";
// A size on the shelf, mm: a plate's two sides, or a bar's length (y 0).
export type ShelfPiece = { size: string; label: string; share: string; x: number; y: number; count: number };
// A batch's part: a plate's flat box, or a length (h 0).
export type CutPart = NestPart;
// The layout saved in Auto Layout, when it still holds every copy: the size it needs with its
// margins, and the sheet picked there.
export type SavedNest = { w: number; h: number; gap: number; margin: number; sheetKey: string };
export type StockNeed = { kind: StockKind; parts: CutPart[]; saved?: SavedNest | null };

// The size key of an offcut, long side first.
export const offcutSize = (w: number, h: number) => (h ? `p${Math.max(w, h)}x${Math.min(w, h)}` : `m${w}`);

type Fill = { rest: CutPart[]; placed: number; left: string | null };
const copies = (parts: CutPart[]) => parts.reduce((n, p) => n + Math.max(0, p.quantity), 0);
const down10 = (n: number) => Math.floor(n / 10) * 10;

// The biggest rectangle beside or above what's used of a sheet (x, y: how far the parts reach).
function strip(w: number, h: number, x: number, y: number, gap: number): string | null {
  const best = [
    [w - x - gap, h],
    [w, h - y - gap],
  ]
    .map(([a, b]) => [down10(a), down10(b)])
    .filter(([a, b]) => a >= MIN_OFFCUT && b >= MIN_OFFCUT)
    .sort((a, b) => b[0] * b[1] - a[0] * a[1])[0];
  return best ? offcutSize(best[0], best[1]) : null;
}
const areaOf = (size: string | null) => (size ? size.slice(1).split("x").reduce((t, n) => t * Number(n), 1) : 0);

function less(parts: CutPart[], placed: { partId: string }[]): CutPart[] {
  const n = new Map<string, number>();
  for (const p of placed) n.set(p.partId, (n.get(p.partId) ?? 0) + 1);
  return parts.map((p) => ({ ...p, quantity: p.quantity - (n.get(p.partId) ?? 0) })).filter((p) => p.quantity > 0);
}

// As many of the parts as one piece takes, and what's left of it.
function fill(need: StockNeed, piece: Pick<ShelfPiece, "x" | "y">): Fill {
  const total = copies(need.parts);
  if (need.kind === "length") {
    const bar = cutLengths(need.parts.map((p) => ({ partId: p.partId, length: p.w, quantity: p.quantity })), piece.x, SAW_KERF).bars[0];
    if (!bar) return { rest: need.parts, placed: 0, left: null };
    const left = Math.floor(piece.x - bar.used);
    return { rest: less(need.parts, bar.cuts), placed: bar.cuts.length, left: left >= MIN_BAR_OFFCUT ? offcutSize(left, 0) : null };
  }
  const { saved } = need;
  const gap = saved?.gap ?? PLATE_GAP;
  const margin = saved?.margin ?? PLATE_MARGIN;
  const ways = [
    [Math.max(piece.x, piece.y), Math.min(piece.x, piece.y)],
    [Math.min(piece.x, piece.y), Math.max(piece.x, piece.y)],
  ];
  if (saved) {
    const lefts = ways.filter(([w, h]) => saved.w <= w + 1e-6 && saved.h <= h + 1e-6).map(([w, h]) => strip(w, h, saved.w - margin, saved.h - margin, gap));
    if (lefts.length) return { rest: [], placed: total, left: lefts.sort((a, b) => areaOf(b) - areaOf(a))[0] };
  }
  return ways
    .map(([w, h]): Fill => {
      const nest = nestParts(need.parts, { sheetW: w, sheetH: h, gap, margin });
      const rest = less(need.parts, nest.placements);
      return { rest, placed: nest.placements.length, left: nest.placements.length ? strip(w, h, margin + nest.width, margin + nest.height, gap) : null };
    })
    .sort((a, b) => b.placed - a.placed || areaOf(b.left) - areaOf(a.left))[0];
}

const big = (p: Pick<ShelfPiece, "x" | "y">) => p.x * (p.y || 1);

export type StockAdvice = {
  take: PieceRow[]; // the pieces suggested, within what the shelf holds
  fits: Set<string>; // the sizes that take every part on their own
  over: number; // copies no piece on the shelf is left for
};

// The piece picked in Auto Layout, else the smallest that takes everything; when none does, the
// biggest first and then again for the rest.
export function adviseStock(need: StockNeed, shelf: ShelfPiece[]): StockAdvice {
  const stock = shelf.filter((p) => p.count > 0 && p.x > 0).sort((a, b) => big(a) - big(b));
  const fits = new Set<string>();
  if (!copies(need.parts)) return { take: [], fits, over: 0 };
  for (const p of stock) if (!fill(need, p).rest.length) fits.add(p.size);
  const picked = need.saved && fits.has(need.saved.sheetKey) ? need.saved.sheetKey : stock.find((p) => fits.has(p.size))?.size;
  if (picked) return { take: [{ size: picked, count: 1 }], fits, over: 0 };

  const left = new Map(stock.map((p) => [p.size, p.count]));
  const take = new Map<string, number>();
  let rest = need.parts;
  for (let i = 0; i < 50 && rest.length; i++) {
    const now = stock.filter((p) => left.get(p.size)! > 0);
    const tries = now.map((p) => ({ p, f: fill({ ...need, saved: null, parts: rest }, p) }));
    const pick = tries.find((t) => !t.f.rest.length) ?? tries.findLast((t) => t.f.placed > 0);
    if (!pick) break;
    left.set(pick.p.size, left.get(pick.p.size)! - 1);
    take.set(pick.p.size, (take.get(pick.p.size) ?? 0) + 1);
    rest = pick.f.rest;
  }
  return { take: [...take].map(([size, count]) => ({ size, count })), fits, over: copies(rest) };
}

// What's worth putting back of the pieces taken: the parts laid on them biggest first. A plate
// gives its last sheet's offcut; every bar gives its own.
export function offcutsOf(need: StockNeed, taken: Pick<ShelfPiece, "x" | "y">[]): string[] {
  let rest = need.parts;
  const out: string[] = [];
  let last: string | null = null;
  const pieces = [...taken].sort((a, b) => big(b) - big(a));
  for (const p of pieces) {
    const f = fill({ ...need, saved: pieces.length === 1 ? need.saved : null, parts: rest }, p);
    if (!f.placed) continue;
    rest = f.rest;
    last = f.left;
    if (need.kind === "length" && f.left) out.push(f.left);
  }
  return need.kind === "length" ? out : last ? [last] : [];
}

// ---------- when the app asks ----------

// What a batch took, as its card shows it (lib/fab/batchStock.ts). `sheet` names the sheet: the
// same for every batch sharing it.
export type StockLine = {
  id: string;
  sheet: string;
  answer: "taken" | "not_ours";
  open: boolean; // a plate whose offcut nobody answered yet
  shared: boolean; // on another batch's sheet
  plate: boolean;
  taken: { label: string; count: number }[];
  kept: string[];
  by: string | null;
  at: string; // when it was answered
  cutFor: CutFor | null; // the parts said to be cut from it (db/schema.ts)
};
export type BatchStockInfo = {
  itemId: string; // the Raw Stock item most of its parts are cut from
  lines: StockLine[]; // the newest last; the ones put back left out
  undone: boolean; // something was put back
  stamp: string; // what the member saw, checked under the lock so two phones take one sheet
};

// "same": it has a sheet, and parts joined it or are cut again after QA ("Same sheet, or another one?").
export type StockQuestion = "take" | "keep" | "putBack" | "same" | null;
// `making`: its parts being made at its machine now. `failedAt`: when a part's last QA failed, while it's
// being made again.
export type SheetPart = { id: string; making: boolean; failedAt: string | null };
export type Asked = { id: string; cut: BatchCut; stock?: BatchStockInfo | null; parts: SheetPart[] };

// A batch as its sheet's questions need it, from its parts as saved.
export function askedOf(batch: { id: string; machine: string | null; stock?: BatchStockInfo | null }, members: readonly (StatusInput & { id: string; qaFail?: { at: string } | null })[]): Asked {
  const { id, machine, stock } = batch;
  return {
    id,
    stock,
    cut: batchCut(machine, members, stock?.lines.some((l) => l.open)),
    parts: members.map((p) => ({ id: p.id, making: !!machine && atMachine(p, machine).at === "making", failedAt: p.qaFail?.at ?? null })),
  };
}

// Its parts the answer doesn't speak for: joined since, or sent back by QA since. A part QA failed counts
// once somebody makes it again; until then nobody needs a sheet.
export function notCutFrom<P extends Pick<SheetPart, "id"> & Partial<SheetPart>>(line: Pick<StockLine, "at" | "cutFor">, parts: readonly P[]): { joined: P[]; again: P[] } {
  const since = Date.parse(line.cutFor?.at ?? line.at);
  const again = parts.filter((p) => !!p.failedAt && Date.parse(p.failedAt) > since);
  return { again, joined: line.cutFor ? parts.filter((p) => !line.cutFor!.parts.includes(p.id) && !again.includes(p)) : [] };
}

// The batches with this open sheet out, the one that took it and those sharing it.
export const onSheet = <B extends Asked>(sheet: string, all: readonly B[]) => all.filter((b) => b.stock?.lines.some((l) => l.open && l.sheet === sheet));

export function stockQuestion(batch: Asked, all: readonly Asked[]): StockQuestion {
  const { stock, cut } = batch;
  if (!stock) return null;
  // A batch finished before this existed is never asked about; one whose sheet was put back is.
  if (!stock.lines.length) return cut === "cutting" || (cut === "cut" && stock.undone) ? "take" : null;
  const open = stock.lines.find((l) => l.open && l.answer === "taken");
  const { joined, again } = notCutFrom(open ?? stock.lines.at(-1)!, batch.parts);
  const recut = again.some((p) => p.making);
  if (!open) {
    const last = stock.lines.at(-1)!;
    // Its sheet is gone (the offcut is answered, a bar's rest went straight back): cut again, it takes one.
    if (recut) return "take";
    // Parts that joined after: a plate is gone, a bar may still hold them. "Not from our shelf" holds for them too.
    if (last.answer === "not_ours" || !joined.some((p) => p.making)) return null;
    return last.plate ? "take" : "same";
  }
  const on = onSheet(open.sheet, all);
  if (on.every((b) => b.cut === "cut")) return "keep";
  if (cut !== "waiting" && (recut || joined.length)) return "same";
  return !open.shared && on.every((b) => b.cut === "waiting") ? "putBack" : null;
}
