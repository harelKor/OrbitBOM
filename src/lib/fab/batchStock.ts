import "server-only";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { NOT_LAID_OUT } from "@/config/rawStock";
import { db, schema } from "@/db";
import type { CutFor } from "@/db/schema";
import { listCategories } from "@/lib/data/categories";
import { batchCut } from "@/lib/fab";
import { categoryOf, getCategory, type InvCategory } from "@/lib/inventory/categories";
import { moveStock, type MoveCtx } from "@/lib/inventory/moves";
import { SIZE_KEY, findPiece, isSheetGoods, pieceBase, pieceLabel, pieceRatio, pieceRows, sortedRows, type PieceBase, type PieceRow } from "@/lib/inventory/stock";
import { amountsToMake, lastQaFails } from "@/lib/qa/qa";
import { batchFlatParts } from "./batchLayout";
import { DEFAULT_GAP, DEFAULT_MARGIN, layoutBox } from "./layout";
import { partSize } from "./rawStock";
import type { ShelfFact } from "./suggestBatches";
import { notCutFrom, type BatchStockInfo, type CutPart, type SavedNest, type ShelfPiece, type StockKind, type StockLine } from "./stockPlan";

// The sheet a Shop Fab batch takes off the shelf and the offcut that comes back
// (plan/batch-stock-moves.md, Harel 2026-12-24). Every change runs in one transaction: the batch is
// locked first and what the member saw (`stamp`) compared with what is saved, so two phones take
// one sheet; then the item, and the very pieces are checked, since moveStock would cut a missing
// size from a bigger one.

const { batchStock, groupMembers, inventoryGroups, inventoryItems, members, partGroups, parts } = schema;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Exec = Pick<typeof db, "select">;
type Row = typeof batchStock.$inferSelect;
type Item = typeof inventoryItems.$inferSelect;
type Who = { id: string };
type Result = { error?: string };

// Thrown inside the transaction, so nothing of a refused change stays.
class Refused extends Error {}
const attempt = async (task: (tx: Tx) => Promise<void>): Promise<Result> => {
  try {
    await db.transaction(task);
    return {};
  } catch (err) {
    if (err instanceof Refused) return { error: err.message };
    throw err;
  }
};

const countOf = (rows: PieceRow[]) => rows.reduce((n, r) => n + r.count, 0);
const stampOf = (live: Row[]) => live.map((r) => `${r.id}:${countOf(r.taken)}:${r.closedAt ? 1 : 0}`).join(",");
const isOpen = (r: Row) => !r.closedAt && !r.putBackAt;
const baseOf = (item: Pick<Item, "name" | "specs" | "category">, cats: InvCategory[]) => pieceBase(item.specs, item.name, categoryOf(item, cats));
const label = (size: string, base: PieceBase) => pieceLabel(size, base).primary;

// Raw stock that is cut on Shop Fab: plates, tubes and shafts; not filament or blocks.
function cutFrom(item: Pick<Item, "name" | "category">, cats: InvCategory[]) {
  const cat = getCategory(cats, categoryOf(item, cats));
  return cat?.group === "consumables" && cat.sheet && !NOT_LAID_OUT.includes(cat.id);
}

// The Raw Stock item most of each batch's parts are cut from.
async function itemsOfBatches(exec: Exec, groupIds: string[], cats: InvCategory[]) {
  const rows = await exec
    .select({ groupId: groupMembers.groupId, id: inventoryItems.id, name: inventoryItems.name, category: inventoryItems.category })
    .from(groupMembers)
    .innerJoin(parts, eq(parts.id, groupMembers.partId))
    .innerJoin(inventoryItems, eq(inventoryItems.id, parts.inventoryItemId))
    .where(and(inArray(groupMembers.groupId, groupIds), isNull(parts.removedFromCadAt)))
    .orderBy(asc(inventoryItems.name));
  const count = new Map<string, Map<string, number>>();
  for (const r of rows.filter((r) => cutFrom(r, cats))) {
    const of = count.get(r.groupId) ?? count.set(r.groupId, new Map()).get(r.groupId)!;
    of.set(r.id, (of.get(r.id) ?? 0) + 1);
  }
  return new Map([...count].map(([g, of]) => [g, [...of].sort((a, b) => b[1] - a[1])[0][0]]));
}

// What each batch took, for its card. A batch with no raw stock item linked is left out: there is
// nothing to ask about.
export async function batchStockInfos(groupIds: string[]): Promise<Map<string, BatchStockInfo>> {
  const out = new Map<string, BatchStockInfo>();
  if (!groupIds.length) return out;
  const cats = await listCategories();
  const [itemOf, rows] = await Promise.all([
    itemsOfBatches(db, groupIds, cats),
    db
      .select({ row: batchStock, item: { name: inventoryItems.name, specs: inventoryItems.specs, category: inventoryItems.category }, by: members.name })
      .from(batchStock)
      .innerJoin(inventoryItems, eq(inventoryItems.id, batchStock.itemId))
      .leftJoin(members, eq(members.id, batchStock.memberId))
      .where(inArray(batchStock.groupId, groupIds))
      .orderBy(asc(batchStock.createdAt), asc(batchStock.id)),
  ]);
  // The sheets shared with these batches may be a deleted batch's.
  const known = new Map(rows.map((r) => [r.row.id, r.row]));
  const far = [...new Set(rows.map((r) => r.row.sharedWith).filter((id): id is string => !!id && !known.has(id)))];
  if (far.length) for (const r of await db.select().from(batchStock).where(inArray(batchStock.id, far))) known.set(r.id, r);
  for (const id of groupIds) {
    const mine = rows.filter((r) => r.row.groupId === id);
    const live = mine.filter((r) => !r.row.putBackAt);
    const itemId = itemOf.get(id) ?? live.at(-1)?.row.itemId;
    if (!itemId) continue;
    out.set(id, {
      itemId,
      undone: live.length < mine.length,
      stamp: stampOf(live.map((r) => r.row)),
      lines: live.map(({ row, item, by }): StockLine => {
        const root = (row.sharedWith && known.get(row.sharedWith)) || row;
        const base = baseOf(item, cats);
        return {
          id: row.id,
          sheet: root.id,
          answer: row.answer,
          open: isOpen(row),
          shared: root !== row,
          plate: base.kind === "xy",
          taken: root.taken.map((t) => ({ label: label(t.size, base), count: t.count })),
          kept: root.kept.map((s) => label(s, base)),
          by,
          at: row.createdAt.toISOString(),
          cutFor: row.cutFor,
        };
      }),
    });
  }
  return out;
}

// ---------- what the window needs ----------

export type StockWindowData = {
  material: string;
  locationId: string | null;
  kind: StockKind;
  sized: boolean; // the item says how big a full piece is, so an offcut can be counted
  shelf: ShelfPiece[]; // biggest first
  parts: CutPart[]; // of every batch on the sheet
  unmeasured: number;
  saved: SavedNest | null;
  taken: Pick<ShelfPiece, "x" | "y">[]; // the open sheet's pieces
  sheets: { id: string; groupId: string; label: string; by: string | null }[]; // other batches' open sheets of this material
};

const sizeOf = (size: string, base: PieceBase): { x: number; y: number } => {
  if (base.kind === "none") return { x: 0, y: 0 };
  if (size[0] === "p") {
    const [x, y] = size.slice(1).split("x").map(Number);
    return { x, y };
  }
  const share = pieceRatio(size, base);
  return base.kind === "mm" ? { x: Math.round(base.length * share), y: 0 } : { x: base.x, y: Math.round(base.y * share) };
};

// What the shelf holds of a raw stock item, the biggest piece first.
function shelfPieces(item: Pick<Item, "name" | "specs" | "category" | "inStock" | "pieces">, cats: InvCategory[]): { kind: StockKind; shelf: ShelfPiece[] } {
  const base = baseOf(item, cats);
  const kind: StockKind = base.kind === "mm" || (base.kind === "none" && !isSheetGoods(getCategory(cats, categoryOf(item, cats))?.label ?? item.name)) ? "length" : "plate";
  const shelf = sortedRows(pieceRows(item.inStock, item.pieces, base), base)
    .filter((r) => r.count > 0)
    .map((r) => ({ size: r.size, label: label(r.size, base), share: pieceLabel(r.size, base).sub, ...sizeOf(r.size, base), count: r.count }));
  return { kind, shelf };
}

// The same for Suggest batches (lib/data/fabSuggest.ts): full pieces and offcuts counted apart.
// "other": a block or a rope, counted but never laid out.
export function shelfFact(item: Parameters<typeof shelfPieces>[0], cats: InvCategory[]): ShelfFact {
  const base = baseOf(item, cats);
  const { kind, shelf } = shelfPieces(item, cats);
  const full = shelf.reduce((n, p) => n + (pieceRatio(p.size, base) >= 0.999 ? p.count : 0), 0);
  return { name: item.name, kind: cutFrom(item, cats) ? kind : "other", full, rest: shelf.reduce((n, p) => n + p.count, 0) - full, pieces: shelf };
}

// The parts' sizes from what is saved already: flat outlines from the 3D meshes, else the size
// measured for the BOM. Never calls Onshape.
async function cutParts(groupIds: string[], kind: StockKind) {
  const all = await db
    .select({ groupId: groupMembers.groupId, machine: partGroups.machine, part: parts })
    .from(groupMembers)
    .innerJoin(parts, eq(parts.id, groupMembers.partId))
    .innerJoin(partGroups, eq(partGroups.id, groupMembers.groupId))
    .where(and(inArray(groupMembers.groupId, groupIds), isNull(parts.removedFromCadAt)));
  const flats = kind === "plate" ? (await Promise.all(groupIds.map((id) => batchFlatParts(id, null)))).flatMap((f) => f.parts) : [];
  const flatOf = new Map(flats.map((f) => [f.partId, f]));
  // Only the pieces each batch still has to make, as the layout has them (fab/toMake.ts): a remake
  // takes a sheet for what failed, and the parts already made aren't cut again.
  const amounts = new Map<string, number>();
  for (const id of groupIds) {
    const mine = all.filter((r) => r.groupId === id);
    if (mine.length) for (const [partId, n] of await amountsToMake(mine[0].machine, mine.map((r) => r.part))) amounts.set(`${id}|${partId}`, n);
  }
  const rows = all.filter((r) => amounts.get(`${r.groupId}|${r.part.id}`)! > 0);
  const out: CutPart[] = [];
  for (const { groupId, part } of rows) {
    const size = flatOf.get(part.id) ?? partSize(part, kind);
    const quantity = Math.max(1, amounts.get(`${groupId}|${part.id}`)!);
    // Its outline too, so the sheet suggested is the one Auto Layout finds.
    if (!("reason" in size)) out.push({ partId: part.id, w: size.w, h: size.h, quantity, ...("outline" in size && { outline: size.outline }) });
  }
  return { parts: out, flats, unmeasured: rows.length - out.length };
}

// A batch whose last sheet is gone takes the next one only for the parts that sheet wasn't for: joined
// since, or failed QA since. Null: it had none yet.
async function notCutYet(groupId: string): Promise<Set<string> | null> {
  const [last] = await db.select().from(batchStock).where(and(eq(batchStock.groupId, groupId), isNull(batchStock.putBackAt))).orderBy(desc(batchStock.createdAt), desc(batchStock.id)).limit(1);
  if (!last) return null;
  const ids = await partsIn(db, groupId);
  const fails = await lastQaFails(ids);
  const { joined, again } = notCutFrom({ at: last.createdAt.toISOString(), cutFor: last.cutFor }, ids.map((id) => ({ id, failedAt: fails.get(id)?.at ?? null })));
  return new Set([...joined, ...again].map((p) => p.id));
}

export async function stockWindow(groupId: string): Promise<StockWindowData | null> {
  const [group] = await db.select().from(partGroups).where(eq(partGroups.id, groupId));
  if (!group) return null;
  const cats = await listCategories();
  const [mine] = await db.select().from(batchStock).where(and(eq(batchStock.groupId, groupId), isNull(batchStock.closedAt), isNull(batchStock.putBackAt)));
  const itemId = mine?.itemId ?? (await itemsOfBatches(db, [groupId], cats)).get(groupId);
  if (!itemId) return null;
  const sheet = mine ? (mine.sharedWith ?? mine.id) : null;
  const [[found], openRows] = await Promise.all([
    db.select({ item: inventoryItems, groupLocation: inventoryGroups.locationId }).from(inventoryItems).leftJoin(inventoryGroups, eq(inventoryGroups.id, inventoryItems.groupId)).where(eq(inventoryItems.id, itemId)),
    db
      .select({ row: batchStock, by: members.name })
      .from(batchStock)
      .leftJoin(members, eq(members.id, batchStock.memberId))
      .where(and(eq(batchStock.itemId, itemId), isNull(batchStock.closedAt), isNull(batchStock.putBackAt))),
  ]);
  if (!found) return null;
  const { item } = found;
  const base = baseOf(item, cats);
  const { kind, shelf } = shelfPieces(item, cats);
  const on = sheet ? openRows.filter(({ row }) => row.id === sheet || row.sharedWith === sheet).map(({ row }) => row.groupId).filter((id): id is string => !!id) : [];
  const all = await cutParts([...new Set([groupId, ...on])], kind);
  const only = mine ? null : await notCutYet(groupId);
  const left = only ? all.parts.filter((p) => only.has(p.partId)) : [];
  const { flats, unmeasured } = all;
  const cut = left.length ? left : all.parts;

  // The layout saved in Auto Layout counts while it holds every copy of the batch, no more and no fewer.
  const layout = group.layoutData;
  const places = layout?.placements ?? [];
  const copies = new Map<string, number>();
  for (const p of places) copies.set(p.partId, (copies.get(p.partId) ?? 0) + 1);
  const whole = on.length < 2 && !!places.length && cut.length > 0 && !unmeasured && copies.size === cut.length && cut.every((p) => copies.get(p.partId) === p.quantity) && flats.length === cut.length;
  const box = whole ? layoutBox(flats, places) : null;
  const margin = layout?.margin ?? DEFAULT_MARGIN;
  const root = openRows.find(({ row }) => row.id === sheet)?.row;
  return {
    material: item.name,
    locationId: item.locationId ?? found.groupLocation ?? null,
    kind,
    sized: base.kind !== "none",
    shelf,
    parts: cut,
    unmeasured,
    saved: box && { w: box.x1 + margin, h: box.y1 + margin, gap: layout?.gap ?? DEFAULT_GAP, margin, sheetKey: layout?.sheetKey ?? "auto" },
    taken: (root?.taken ?? []).flatMap((t) => Array.from({ length: t.count }, () => sizeOf(t.size, base))),
    sheets: openRows
      .filter(({ row }) => !row.sharedWith && row.id !== sheet && row.answer === "taken" && row.groupId && row.robotId === group.robotId)
      .map(({ row, by }) => ({ id: row.id, groupId: row.groupId!, label: row.taken.map((t) => `${t.count} × ${label(t.size, base)}`).join(" + "), by })),
  };
}

// ---------- the changes ----------

const partsIn = async (exec: Exec, groupId: string) =>
  (await exec.select({ id: parts.id }).from(groupMembers).innerJoin(parts, eq(parts.id, groupMembers.partId)).where(and(eq(groupMembers.groupId, groupId), isNull(parts.removedFromCadAt)))).map((p) => p.id);
// Every part in the batch now is cut from the sheet being answered for.
const cutForAll = async (tx: Tx, groupId: string): Promise<CutFor> => ({ parts: await partsIn(tx, groupId), at: new Date().toISOString() });

// The batch, locked, with its live rows; refused when they aren't what the member saw.
async function lockBatch(tx: Tx, groupId: string, stamp: string | null) {
  const [group] = await tx.select({ id: partGroups.id, robotId: partGroups.robotId, machine: partGroups.machine }).from(partGroups).where(eq(partGroups.id, groupId)).for("update");
  if (!group) throw new Refused("That batch was deleted.");
  const live = await tx.select().from(batchStock).where(and(eq(batchStock.groupId, groupId), isNull(batchStock.putBackAt))).orderBy(asc(batchStock.createdAt), asc(batchStock.id));
  if (stamp !== null && stampOf(live) !== stamp) {
    const last = live.at(-1);
    const [by] = last?.memberId ? await tx.select({ name: members.name }).from(members).where(eq(members.id, last.memberId)) : [];
    throw new Refused(by ? `${by.name} already answered for this batch.` : "Someone already answered for this batch.");
  }
  return { group, live };
}

async function lockItem(tx: Tx, itemId: string, cats: InvCategory[]) {
  const [item] = await tx.select().from(inventoryItems).where(eq(inventoryItems.id, itemId)).for("update");
  if (!item) throw new Refused("That item was deleted.");
  const base = baseOf(item, cats);
  return { item, base, rows: pieceRows(item.inStock, item.pieces, base) };
}

// Pieces off the shelf, each the very size asked for; the share of a full piece they were.
async function takePieces(tx: Tx, itemId: string, pieces: PieceRow[], gone: (label: string) => string, reason: "used" | "counted", ctx: MoveCtx) {
  const { base, rows } = await lockItem(tx, itemId, ctx.cats!);
  const want = new Map<string, number>();
  for (const p of pieces) {
    const row = findPiece(rows, p.size, base);
    const n = (want.get(row?.size ?? p.size) ?? 0) + p.count;
    if (!row || row.count < n) throw new Refused(gone(label(p.size, base)));
    want.set(row.size, n);
  }
  let share = 0;
  for (const [size, n] of want)
    for (let i = 0; i < n; i++) {
      const moved = await moveStock(tx, { itemId, delta: -1, reason, size }, ctx);
      share += moved ? moved.from - moved.to : 0;
    }
  return share;
}

async function addPieces(tx: Tx, itemId: string, pieces: PieceRow[], ctx: MoveCtx) {
  const { base, rows } = await lockItem(tx, itemId, ctx.cats!);
  let share = 0;
  for (const p of pieces) {
    const size = findPiece(rows, p.size, base)?.size ?? p.size;
    for (let i = 0; i < p.count; i++) {
      const moved = await moveStock(tx, { itemId, delta: 1, reason: "returned", size }, ctx);
      share += moved ? moved.to - moved.from : 0;
    }
  }
  return share;
}

const each = (sizes: string[]): PieceRow[] => sizes.map((size) => ({ size, count: 1 }));

// Offcuts back on the shelf, out of the share that was taken.
async function keepPieces(tx: Tx, itemId: string, kept: string[], takenShare: number, ctx: MoveCtx) {
  if (!kept.length) return 0;
  const { base } = await lockItem(tx, itemId, ctx.cats!);
  if (base.kind === "none") throw new Refused("Give the item its size in Inventory first, so an offcut can be counted.");
  if (kept.some((s) => s[0] !== (base.kind === "xy" ? "p" : "m"))) throw new Refused("Unknown piece size.");
  if (kept.reduce((t, s) => t + pieceRatio(s, base), 0) > takenShare + 1e-3) throw new Refused("That's more than was taken.");
  return addPieces(tx, itemId, each(kept), ctx);
}

const validPieces = (pieces: PieceRow[]) => pieces.length > 0 && countOf(pieces) <= 50 && pieces.every((p) => SIZE_KEY.test(p.size) && Number.isInteger(p.count) && p.count > 0);
const validKept = (kept: string[]) => kept.length <= 50 && kept.every((s) => /^(m|p)/.test(s) && SIZE_KEY.test(s) && !/[mpx]0/.test(s));
const ctxOf = async (who: Who): Promise<MoveCtx> => ({ memberId: who.id, via: "ui", cats: await listCategories() });

// "Take it": the pieces leave the shelf. A bar's rest goes straight back (`kept`), so its answer is
// closed at once; a plate stays open until its offcut is answered. With a sheet out already
// (Take another) the pieces join it.
export async function takeForBatch(groupId: string, stamp: string, pieces: PieceRow[], kept: string[], who: Who): Promise<Result> {
  if (!validPieces(pieces) || !validKept(kept)) return { error: "Unknown piece size." };
  const ctx = await ctxOf(who);
  return attempt(async (tx) => {
    const { group, live } = await lockBatch(tx, groupId, stamp);
    const mine = live.find((r) => isOpen(r) && r.answer === "taken");
    const itemId = mine?.itemId ?? (await itemsOfBatches(tx, [groupId], ctx.cats!)).get(groupId);
    if (!itemId) throw new Refused("These parts aren't linked to a raw stock item.");
    // The sheet's row before the item, as undoing and keeping the offcut lock them.
    const [root] = mine ? await tx.select().from(batchStock).where(eq(batchStock.id, mine.sharedWith ?? mine.id)).for("update") : [];
    if (mine && (!root || !isOpen(root))) throw new Refused("Someone already answered for this batch.");
    const { base } = await lockItem(tx, itemId, ctx.cats!);
    const share = await takePieces(tx, itemId, pieces, (l) => `Someone took the last ${l}.`, "used", ctx);
    const back = base.kind === "mm" ? await keepPieces(tx, itemId, kept, share, ctx) : 0;
    const cutFor = await cutForAll(tx, groupId);
    if (root) {
      const taken = [...root.taken];
      for (const p of pieces) {
        const at = taken.findIndex((t) => t.size === p.size);
        if (at < 0) taken.push(p);
        else taken[at] = { size: p.size, count: taken[at].count + p.count };
      }
      await tx.update(batchStock).set({ taken, takenShare: root.takenShare + share }).where(eq(batchStock.id, root.id));
      await tx.update(batchStock).set({ cutFor }).where(eq(batchStock.id, mine!.id));
      return;
    }
    await tx.insert(batchStock).values({
      groupId,
      robotId: group.robotId,
      itemId,
      answer: "taken",
      taken: pieces,
      kept: base.kind === "mm" ? kept : [],
      takenShare: share,
      keptShare: back,
      memberId: who.id,
      closedAt: base.kind === "mm" ? new Date() : null,
      cutFor,
    });
  });
}

// "Same sheet as another batch": it points at that batch's sheet and takes nothing.
export async function shareForBatch(groupId: string, stamp: string, sheet: string, who: Who): Promise<Result> {
  return attempt(async (tx) => {
    const { group, live } = await lockBatch(tx, groupId, stamp);
    if (live.some(isOpen)) throw new Refused("Someone already answered for this batch.");
    const [root] = await tx.select().from(batchStock).where(eq(batchStock.id, sheet)).for("update");
    if (!root || !isOpen(root) || root.sharedWith || root.answer !== "taken" || root.groupId === groupId || root.robotId !== group.robotId) throw new Refused("That sheet isn't out any more.");
    await tx.insert(batchStock).values({ groupId, robotId: group.robotId, itemId: root.itemId, answer: "taken", sharedWith: root.id, memberId: who.id, cutFor: await cutForAll(tx, groupId) });
  });
}

// "Same sheet": what joined, or is cut again after QA, comes from the sheet it already has (Harel,
// 2026-12-31). Nothing moves on the shelf. Of a bar too, whose answer is closed as it's taken.
export async function sameForBatch(groupId: string, stamp: string): Promise<Result> {
  return attempt(async (tx) => {
    const { live } = await lockBatch(tx, groupId, stamp);
    const taken = live.filter((r) => r.answer === "taken");
    const mine = taken.find(isOpen) ?? taken.at(-1);
    if (!mine) throw new Refused("This batch has no sheet out.");
    await tx.update(batchStock).set({ cutFor: await cutForAll(tx, groupId) }).where(eq(batchStock.id, mine.id));
  });
}

// "Not from our shelf": saved as the answer, so nobody is asked again.
export async function notOursForBatch(groupId: string, stamp: string, who: Who): Promise<Result> {
  const cats = await listCategories();
  return attempt(async (tx) => {
    const { group, live } = await lockBatch(tx, groupId, stamp);
    if (live.some(isOpen)) throw new Refused("Someone already answered for this batch.");
    const itemId = (await itemsOfBatches(tx, [groupId], cats)).get(groupId);
    if (!itemId) throw new Refused("These parts aren't linked to a raw stock item.");
    await tx.insert(batchStock).values({ groupId, robotId: group.robotId, itemId, answer: "not_ours", memberId: who.id, closedAt: new Date(), cutFor: await cutForAll(tx, groupId) });
  });
}

// "Keep it" / "Nothing left" (`kept` empty): the offcut's answer, for every batch on the sheet. A
// plate answered with nothing can still get its offcut afterwards.
export async function keepForBatch(groupId: string, stamp: string, kept: string[], who: Who): Promise<Result> {
  if (!validKept(kept)) return { error: "Unknown piece size." };
  const ctx = await ctxOf(who);
  return attempt(async (tx) => {
    const { live } = await lockBatch(tx, groupId, stamp);
    const mine = live.find((r) => isOpen(r) && r.answer === "taken") ?? live.findLast((r) => r.answer === "taken");
    const [root] = mine ? await tx.select().from(batchStock).where(eq(batchStock.id, mine.sharedWith ?? mine.id)).for("update") : [];
    if (!mine || !root || root.putBackAt) throw new Refused("This batch has no sheet out.");
    if (root.kept.length || (root.closedAt && isOpen(mine))) throw new Refused("The offcut is already back on the shelf.");
    const share = await keepPieces(tx, root.itemId, kept, root.takenShare, ctx);
    const closedAt = new Date();
    await tx.update(batchStock).set({ kept, keptShare: share, closedAt }).where(eq(batchStock.id, root.id));
    await tx.update(batchStock).set({ closedAt }).where(and(eq(batchStock.sharedWith, root.id), isNull(batchStock.closedAt), isNull(batchStock.putBackAt)));
  });
}

// The pieces back on the shelf by their sizes (a move keeps only a share, so undoing the moves
// would lose them) and the offcut off it again.
async function undoRow(tx: Tx, row: Row, ctx: MoveCtx) {
  const putBackAt = new Date();
  const [now] = await tx.select().from(batchStock).where(eq(batchStock.id, row.id)).for("update");
  if (!now || now.putBackAt) throw new Refused("Someone already undid this.");
  if (now.answer === "taken" && !now.sharedWith) {
    if (now.kept.length) await takePieces(tx, now.itemId, each(now.kept), (l) => `The ${l} offcut was already used, so nothing changed.`, "counted", ctx);
    await addPieces(tx, now.itemId, now.taken, ctx);
    await tx.update(batchStock).set({ putBackAt }).where(and(eq(batchStock.sharedWith, now.id), isNull(batchStock.putBackAt)));
  }
  await tx.update(batchStock).set({ putBackAt }).where(eq(batchStock.id, now.id));
}

export async function undoForBatch(groupId: string, stamp: string, line: string, who: Who): Promise<Result> {
  const ctx = await ctxOf(who);
  return attempt(async (tx) => {
    const { live } = await lockBatch(tx, groupId, stamp);
    const row = live.find((r) => r.id === line);
    if (!row) throw new Refused("Someone already undid this.");
    await undoRow(tx, row, ctx);
  });
}

// Deletes the batch; with `putBack` its sheet goes back first, when nobody started cutting it.
export async function deleteBatch(groupId: string, putBack: boolean, who: Who): Promise<Result> {
  const ctx = await ctxOf(who);
  return attempt(async (tx) => {
    if (putBack) {
      const { group, live } = await lockBatch(tx, groupId, null);
      const open = live.find((r) => isOpen(r) && r.answer === "taken" && !r.sharedWith);
      if (open) {
        const list = await tx.select({ part: parts }).from(groupMembers).innerJoin(parts, eq(parts.id, groupMembers.partId)).where(and(eq(groupMembers.groupId, groupId), isNull(parts.removedFromCadAt)));
        const [other] = await tx.select({ id: batchStock.id }).from(batchStock).where(and(eq(batchStock.sharedWith, open.id), isNull(batchStock.putBackAt)));
        if (batchCut(group.machine, list.map((r) => r.part), true) === "waiting" && !other) await undoRow(tx, open, ctx);
      }
    }
    await tx.delete(partGroups).where(eq(partGroups.id, groupId));
  });
}
