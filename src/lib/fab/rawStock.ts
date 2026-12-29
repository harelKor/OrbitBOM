// The robot's Raw stock planner (Harel, 2026-11-07): the robot's plate, tube, box tube and shaft
// parts grouped by stock (material and size), every copy still to cut laid out on the shelf's
// pieces, then on what's on order, then on new pieces of one chosen size: how many to order
// (Harel, 2026-12-24; plan/raw-stock-season.md). One robot's parts, or a season's two robots'
// together. Pure: the server groups the parts (src/lib/data/rawStock.ts) and the browser lays them
// out, so the small server never nests.
//
// A group is the Raw Stock inventory item the parts are linked to (the item already is "material
// + thickness" or "material + profile + wall"). Parts with a material but no item are grouped by
// their material and measured stock shape (Harel, 2026-11-07). Sizes come from the shape the
// review measured from the robot's 3D model (`geometry.shape`), else its bounding box.

import { NOT_LAID_OUT, PLATE_GAP, PLATE_MARGIN, PLATE_PRESETS, LENGTH_PRESETS, SAW_KERF } from "@/config/rawStock";
import { getMachine, isFactoryFabMachine } from "@/config/machines";
import { getStatus } from "@/config/statuses";
import type { PartGeometry } from "@/db/schema";
import { categoryOf, getCategory, type InvCategory } from "@/lib/inventory/categories";
import { isSheetGoods, pieceBase, pieceRows, sortedRows, SIZE_KEY, type StoredPieces } from "@/lib/inventory/stock";
import { computeStatus, isCotsProcess, isDone, isRemake, processesOf, stageOf, statusQuantity, type StatusInput } from "@/lib/status";
import { cornerOf, cutLengths, footprint, nestOnSheets, nestParts, type Nest } from "./layout";

export type StockKind = "plate" | "length";

export type RawPartRow = StatusInput & {
  id: string;
  name: string;
  systemName: string;
  material: string | null;
  inventoryItemId: string | null;
  geometry: PartGeometry | null;
  robotName?: string;
  orderQty?: number | null; // the amount its own order card buys (a part whose Process 1 is COTS)
  spares?: number; // spares not made or started yet (sparesShort)
  sheetOut?: boolean; // its batch has its material already (batch_stock), though nobody started this part
  forTwin?: boolean; // Robot A doesn't have this system yet: counted a second time for it
};
// `onOrder`: full pieces on their way; `seasonShort`: what Needed for Season still misses after them.
export type RawItemRow = { id: string; name: string; category: string | null; specs: Record<string, string>; inStock: number; pieces: StoredPieces; onOrder?: number; seasonShort?: number };

export type RawPart = {
  partId: string;
  name: string;
  systemName: string;
  robotName?: string;
  quantity: number; // copies still to cut
  total: number; // every copy, cut ones included
  forTwin: number; // of them, for Robot A's copy of a system it doesn't have yet
  spares: number; // of them, spares not made yet
  status: string;
  color: string;
  w: number; // plate: the longer side; length: the part's length (mm)
  h: number; // plate: the shorter side; length: 0
  approx: boolean; // from the bounding box, not a measured stock shape
};
export type RawSize = { size: string; label: string; onShelf: number };
export type Uncounted = { partId: string; name: string; systemName: string; robotName?: string; reason: string };
export type RawGroup = {
  key: string; // the item's id, or "auto:…" for parts with no item
  itemId: string | null;
  title: string;
  subtitle: string; // the category, or "Not linked to an item"
  kind: StockKind;
  parts: RawPart[];
  missing: { partId: string; name: string; reason: string }[];
  sizes: RawSize[]; // the item's shelf pieces first, then the presets
  size: string; // the chosen piece size
  full: string | null; // the item's own full piece, the only size an order adds to the shelf
  onOrder: number; // full pieces on their way
  seasonShort: number; // full pieces Needed for Season misses, whatever the parts take
};

const r1 = (n: number) => Math.round(n * 10) / 10;
// Statuses in which a part waits for its cutting process: its material is still on the shelf.
const WAITING: readonly string[] = ["Not Started", "Released", "Gcoded", "Released P2+"];

// The process that cuts the part from its stock: Process 1, or Process 2 when Process 1 is COTS.
const cuttingIndex = (part: StatusInput) => (isCotsProcess(part) ? 1 : 0);

// Whether the part is cut from our stock at all. Zivudim and Beth El never cut on our sheets
// (Harel, 2026-12-24) and prints take filament; Hadasa works like an in-house machine. A part bought
// as its Process 1 on its own card (an amount, not 0) brings its material with it.
export function fromOurStock(row: StatusInput & { orderQty?: number | null }): boolean {
  if (row.classification === "cots" || row.classification === "external") return false;
  if (isCotsProcess(row) && row.orderQty !== 0) return false;
  const machine = processesOf(row)[cuttingIndex(row)]?.machine;
  return !isFactoryFabMachine(machine) && getMachine(machine ?? "")?.kind !== "print";
}

// How many copies still need material. A part gets its own when its cutting starts, the moment a
// batch takes its sheet off the shelf, for every copy it was released for; copies CAD added since
// still need theirs. `sheetOut`: its batch took the sheet, so a part waiting beside the one being
// cut doesn't ask for it too. A remake needs new material whatever its batch took: for the pieces
// that failed QA, or all of it for a Reproduction picked by hand.
export function leftToCut(part: StatusInput, sheetOut = false): number {
  const all = Math.max(part.quantity, statusQuantity(part), 1);
  if (isRemake(part) && stageOf(part).index === cuttingIndex(part)) return all - processesOf(part)[cuttingIndex(part)].done;
  if (computeStatus(part) === "Reproduction") return all;
  const rest = all - statusQuantity(part);
  if (isDone(part)) return rest;
  const { status, index, midQa } = stageOf(part);
  const cutting = cuttingIndex(part);
  return !sheetOut && (index < cutting || (index === cutting && (midQa || WAITING.includes(status)))) ? all : rest;
}

export function sizeLabel(size: string): string {
  if (size[0] === "m") return `${size.slice(1)} mm`;
  if (size[0] === "p") return size.slice(1).replace("x", "×");
  return size;
}

// "500x900" or "500×900" for a plate, "1000" for a length; null when it isn't one.
export function parseCustomSize(text: string, kind: StockKind): string | null {
  if (kind === "plate") {
    const m = /^\s*(\d{2,5})\s*[x×*]\s*(\d{2,5})\s*$/.exec(text);
    return m ? `p${Number(m[1])}x${Number(m[2])}` : null;
  }
  const m = /^\s*(\d{2,5})\s*(mm)?\s*$/.exec(text);
  return m ? `m${Number(m[1])}` : null;
}

// A size key's piece, mm: plates long side first.
export function pieceOf(size: string): { w: number; h: number } | null {
  if (!SIZE_KEY.test(size)) return null;
  if (size[0] === "m") return { w: Number(size.slice(1)), h: 0 };
  if (size[0] === "p") {
    const [a, b] = size.slice(1).split("x").map(Number);
    return { w: Math.max(a, b), h: Math.min(a, b) };
  }
  return null;
}

const NO_SIZE = "No size measured yet: update the robot's 3D model.";

export function partSize(row: Pick<RawPartRow, "geometry">, kind: StockKind): { w: number; h: number; approx: boolean } | { reason: string } {
  const g = row.geometry;
  const shape = g?.shape;
  if (kind === "plate") {
    if (shape?.kind === "plate" && shape.d1 && shape.d2) return { w: Math.max(shape.d1, shape.d2), h: Math.min(shape.d1, shape.d2), approx: false };
    if (g?.sheetMetal) return { reason: "Sheet metal: its flat size isn't measured here. Lay it out in To Fab." };
    if (g?.bbox) return { w: g.bbox[2], h: g.bbox[1], approx: true };
  } else {
    if (shape?.length && shape.kind !== "plate" && shape.kind !== "block") return { w: shape.length, h: 0, approx: false };
    if (g?.bbox) return { w: g.bbox[2], h: 0, approx: true };
  }
  return { reason: NO_SIZE };
}

// The stock a part with no item is cut from, by its material and measured shape.
export function autoStock(row: Pick<RawPartRow, "geometry" | "material">): { key: string; title: string; kind: StockKind } | null {
  const s = row.geometry?.shape;
  const mat = row.material?.trim();
  if (!s || !mat) return null;
  if (s.kind === "plate" && s.t) return { key: `plate|${mat}|${r1(s.t)}`, title: `${mat} ${r1(s.t)}mm plate`, kind: "plate" };
  if (s.kind === "box-tube" && s.d1 && s.d2) {
    const wall = s.wall ? `x${r1(s.wall)}` : "";
    return { key: `box|${mat}|${r1(s.d1)}x${r1(s.d2)}${wall}`, title: `${mat} ${r1(s.d1)}x${r1(s.d2)}${wall} box tube`, kind: "length" };
  }
  if (s.kind === "round-tube" && s.d2) {
    const wall = s.wall ? `x${r1(s.wall)}` : "";
    return { key: `tube|${mat}|${r1(s.d2)}${wall}`, title: `${mat} ${r1(s.d2)}${wall} tube`, kind: "length" };
  }
  if (s.kind === "hex" && s.d1) return { key: `hex|${mat}|${r1(s.d1)}`, title: `${mat} ${r1(s.d1)}mm hex${s.thunder ? " (ThunderHex)" : ""}`, kind: "length" };
  if (s.kind === "rod" && s.d1) return { key: `rod|${mat}|${r1(s.d1)}`, title: `${mat} Ø${r1(s.d1)}mm rod`, kind: "length" };
  return null;
}

// The item's kind: a sheet size or a length on it, else what its category's name says.
function itemKind(item: RawItemRow, cat: InvCategory | undefined): StockKind {
  const base = pieceBase(item.specs, item.name, item.category);
  if (base.kind === "xy") return "plate";
  if (base.kind === "mm") return "length";
  return isSheetGoods(cat?.label ?? item.name) ? "plate" : "length";
}

// The item's own full piece as a size, when it has one of this kind.
function fullSize(item: RawItemRow | null, kind: StockKind): string | null {
  if (!item) return null;
  const base = pieceBase(item.specs, item.name, item.category);
  return base.kind === "xy" && kind === "plate" ? `p${base.x}x${base.y}` : base.kind === "mm" && kind === "length" ? `m${base.length}` : null;
}

function shelfSizes(item: RawItemRow | null, kind: StockKind): RawSize[] {
  const presets = kind === "plate" ? PLATE_PRESETS : LENGTH_PRESETS;
  const out: RawSize[] = [];
  if (item) {
    const base = pieceBase(item.specs, item.name, item.category);
    // The full piece first (its sheet size or length), then the pieces on the shelf.
    const full = fullSize(item, kind);
    if (full) out.push({ size: full, label: sizeLabel(full), onShelf: 0 });
    if (base.kind !== "none") {
      for (const r of sortedRows(pieceRows(item.inStock, item.pieces, base), base)) {
        if (r.count <= 0) continue; // a size the shelf has none of
        let size = r.size;
        // A fraction ("½") as the real piece off the full one.
        if (size[0] === "f" && full) {
          const share = Number(size.slice(1)) / 12;
          size = base.kind === "mm" ? `m${Math.round(base.length * share)}` : base.kind === "xy" ? `p${base.x}x${Math.round(base.y * share)}` : size;
        }
        if (!pieceOf(size) || (kind === "plate") !== (size[0] === "p")) continue;
        const have = out.find((s) => s.size === size);
        if (have) have.onShelf += r.count;
        else out.push({ size, label: sizeLabel(size), onShelf: r.count });
      }
    }
  }
  for (const p of presets) if (!out.some((s) => s.size === p)) out.push({ size: p, label: sizeLabel(p), onShelf: 0 });
  return out;
}

// The parts as stock groups, and those that need stock but can't be counted. `saved`: the piece
// size the team chose per group.
export function groupRawStock(rows: RawPartRow[], items: RawItemRow[], cats: InvCategory[], saved: Record<string, string> = {}): { groups: RawGroup[]; uncounted: Uncounted[] } {
  type Made = RawGroup & { item: RawItemRow | null };
  const itemById = new Map(items.map((i) => [i.id, i]));
  const groups = new Map<string, Made>();
  const uncounted: Uncounted[] = [];
  const add = (row: RawPartRow, of: Pick<RawGroup, "key" | "title" | "subtitle" | "kind"> & { item: RawItemRow | null }) => {
    const need = countOf(row);
    let g = groups.get(of.key);
    if (!g)
      groups.set(of.key, (g = { ...of, itemId: of.item?.id ?? null, parts: [], missing: [], sizes: [], size: "", full: fullSize(of.item, of.kind), onOrder: of.item?.onOrder ?? 0, seasonShort: of.item?.seasonShort ?? 0 }));
    const size = partSize(row, g.kind);
    if (!("reason" in size)) {
      const status = computeStatus(row);
      g.parts.push({ partId: row.id, name: row.name, systemName: row.systemName, robotName: row.robotName, ...need, status, color: getStatus(status)?.color ?? "#94a3b8", ...size });
    } else if (need.quantity) g.missing.push({ partId: row.id, name: row.name, reason: size.reason });
  };
  for (const row of rows) {
    if (!fromOurStock(row)) continue;
    const item = row.inventoryItemId ? itemById.get(row.inventoryItemId) : undefined;
    if (item) {
      const cat = getCategory(cats, categoryOf(item, cats));
      if (cat?.group !== "consumables" || NOT_LAID_OUT.includes(cat.id)) continue;
      add(row, { key: item.id, item, title: item.name, subtitle: cat.label, kind: itemKind(item, cat) });
      continue;
    }
    if (row.inventoryItemId) continue;
    const skip = (reason: string) => {
      if (countOf(row).quantity) uncounted.push({ partId: row.id, name: row.name, systemName: row.systemName, robotName: row.robotName, reason });
    };
    if (!row.material?.trim()) {
      skip("No material set.");
      continue;
    }
    // A material named like filament or billet stock isn't laid out either.
    if (NOT_LAID_OUT.includes(categoryOf({ name: row.material, category: null }, cats))) continue;
    const auto = autoStock(row);
    if (auto) add(row, { key: `auto:${auto.key}`, item: null, title: auto.title, subtitle: "Not linked to an inventory item", kind: auto.kind });
    else if (!row.geometry?.shape) skip(NO_SIZE);
  }
  const list = [...groups.values()]
    .filter((g) => g.parts.length || g.missing.length)
    .map(({ item, ...g }) => {
      const sizes = shelfSizes(item, g.kind);
      const want = saved[g.key];
      const ok = want && pieceOf(want) && (g.kind === "plate") === (want[0] === "p");
      if (ok && !sizes.some((s) => s.size === want)) sizes.push({ size: want, label: sizeLabel(want), onShelf: 0 });
      return { ...g, sizes, size: ok ? want : sizes[0].size };
    })
    .sort((a, b) => Number(!!b.itemId) - Number(!!a.itemId) || (a.kind === b.kind ? 0 : a.kind === "plate" ? -1 : 1) || a.title.localeCompare(b.title));
  return { groups: list, uncounted };
}

// A row's copies: still to cut, and in all. Robot A's stand-in copies are cut from nothing yet.
function countOf(row: RawPartRow) {
  const forTwin = row.forTwin ? Math.max(1, row.quantity) : 0;
  const spares = row.spares ?? 0;
  const more = forTwin + spares;
  return { quantity: leftToCut(row, row.sheetOut) + more, total: Math.max(row.quantity, statusQuantity(row), 1) + more, forTwin, spares };
}

// ---------- the layout of one group on one piece size ----------

// x, y, w, h: the copy's box on the piece. `place`: where its flat-frame origin went and its turn,
// to draw its real outline (plates).
export type PlanItem = { partId: string; copy: number; x: number; y: number; w: number; h: number; place?: { x: number; y: number; rotation: number } };
// `from`: a piece on the shelf, a full one on order, or a new one. `used`: share of the piece's
// area or length the parts take.
export type PlanPiece = { items: PlanItem[]; used: number; w: number; h: number; from: "shelf" | "order" | "new" };
export type RawPlan = {
  pieces: PlanPiece[];
  fromShelf: number;
  fromOrder: number;
  fresh: number; // new pieces the parts take
  tooBig: string[]; // part ids that don't fit on one piece
  usage: number; // the parts' share of all the pieces (0-1)
  copies: number; // copies laid out: the ones still to cut
  total: number; // with the ones cut already
};

// The pieces there already: the shelf's, smallest first so offcuts go before full pieces, then the
// full ones on order.
function openPieces(group: Pick<RawGroup, "sizes" | "full" | "onOrder">) {
  const area = (p: { w: number; h: number }) => p.w * (p.h || 1);
  const shelf = group.sizes
    .flatMap((s) => {
      const p = s.onShelf > 0 ? pieceOf(s.size) : null;
      return p ? Array.from({ length: s.onShelf }, () => ({ ...p, from: "shelf" as const })) : [];
    })
    .sort((a, b) => area(a) - area(b));
  const full = group.full ? pieceOf(group.full) : null;
  return [...shelf, ...(full ? Array.from({ length: Math.max(0, Math.floor(group.onOrder)) }, () => ({ ...full, from: "order" as const })) : [])];
}

// `flats`: plate parts' real flat sizes (from their outlines), used in place of the measured
// rectangle so an outline drawn in its box fits it.
export function planGroup(group: Pick<RawGroup, "kind" | "parts" | "sizes" | "full" | "onOrder">, size: string, flats?: Map<string, { w: number; h: number }>): RawPlan {
  const piece = pieceOf(size) ?? { w: 0, h: 0 };
  const open = openPieces(group);
  const plan = (pieces: PlanPiece[], tooBig: string[]): RawPlan => ({
    pieces,
    fromShelf: pieces.filter((p) => p.from === "shelf").length,
    fromOrder: pieces.filter((p) => p.from === "order").length,
    fresh: pieces.filter((p) => p.from === "new").length,
    tooBig,
    usage: pieces.length ? pieces.reduce((t, p) => t + p.used * p.w * (p.h || 1), 0) / pieces.reduce((t, p) => t + p.w * (p.h || 1), 0) : 0,
    copies: group.parts.reduce((t, p) => t + p.quantity, 0),
    total: group.parts.reduce((t, p) => t + p.total, 0),
  });
  if (group.kind === "plate") {
    const sized = group.parts.map((p) => {
      const f = flats?.get(p.partId);
      return f ? { ...p, w: f.w, h: f.h } : p;
    });
    const byId = new Map(sized.map((p) => [p.partId, p]));
    const laid = (nest: Nest, w: number, h: number, from: PlanPiece["from"]): PlanPiece => {
      const items = nest.placements.map((pl) => {
        const part = byId.get(pl.partId)!;
        const [x, y] = cornerOf(part, pl);
        const [iw, ih] = footprint(part, pl.rotation);
        return { partId: pl.partId, copy: pl.copy, x, y, w: iw, h: ih, place: { x: pl.x, y: pl.y, rotation: pl.rotation } };
      });
      return { items, used: items.reduce((t, i) => t + i.w * i.h, 0) / (w * h || 1), w, h, from };
    };
    const pieces: PlanPiece[] = [];
    let rest = sized.filter((p) => p.quantity > 0);
    let skip = ""; // a size nothing left fits on: its other pieces aren't tried
    for (const o of open) {
      if (!rest.length) break;
      if (skip === `${o.w}x${o.h}`) continue;
      const nest = nestParts(rest, { sheetW: o.w, sheetH: o.h, gap: PLATE_GAP, margin: PLATE_MARGIN });
      if (!nest.placements.length) {
        skip = `${o.w}x${o.h}`;
        continue;
      }
      pieces.push(laid(nest, o.w, o.h, o.from));
      const left = new Map<string, number>();
      nest.unplaced.forEach((u) => left.set(u.partId, (left.get(u.partId) ?? 0) + 1));
      rest = rest.map((p) => ({ ...p, quantity: left.get(p.partId) ?? 0 })).filter((p) => p.quantity > 0);
    }
    const { sheets, tooBig } = nestOnSheets(rest, piece.w, piece.h, PLATE_GAP, PLATE_MARGIN);
    return plan([...pieces, ...sheets.map((s) => laid(s, piece.w, piece.h, "new"))], tooBig);
  }
  const { bars, tooLong } = cutLengths(
    group.parts.map((p) => ({ partId: p.partId, length: p.w, quantity: p.quantity })),
    piece.w,
    SAW_KERF,
    open.map((o) => o.w),
  );
  const pieces = bars.map((b): PlanPiece => {
    const items = b.cuts.map((c) => ({ partId: c.partId, copy: c.copy, x: c.start, y: 0, w: c.length, h: 0 }));
    return { items, used: items.reduce((t, i) => t + i.w, 0) / (b.length || 1), w: b.length, h: 0, from: b.open === null ? "new" : open[b.open].from };
  });
  return plan(pieces, tooLong);
}

// What to order of a group, in pieces of the chosen size. Needed for Season is counted in the
// item's own full pieces; it wins when it misses more, and is never added to the parts' need.
export function toOrder(group: Pick<RawGroup, "full" | "seasonShort">, plan: RawPlan, size: string): { count: number; forSeason: boolean } {
  const season = size === group.full ? group.seasonShort : 0;
  return { count: Math.max(plan.fresh, season), forSeason: season > plan.fresh };
}
