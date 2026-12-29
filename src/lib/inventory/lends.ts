import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { LendKind } from "@/db/schema";
import { listCategories } from "@/lib/data/categories";
import { categoryOf, getCategory } from "./categories";
import { deleteToTrash } from "@/lib/trash";
import { usageOf } from "@/lib/data/inventory";
import { moveStock, undoMoves, type MoveCtx } from "./moves";
import { leftOnShelf } from "./takePlan";

// Lending parts to other teams (Inventory → Lending, Harel 2026-12-04). A lend's items leave the
// shelf as "lent" moves and come back one by one as "returned" ones, always through moveStock, so
// the shelf count, the item's history and Recent actions all see them.
// Lend to us (Harel, 2026-12-17) is the same thing the other way: a lend with direction "in", whose
// items come onto the shelf as "borrowed" moves and leave as "gave_back" ones.

const { lends, lendItems, inventoryItems, inventoryMoves } = schema;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// A shelf item (`variantId`: the variant to take from first), or a custom part that isn't on the
// shelf: only its name, no stock moves (Harel, 2026-12-04).
// `made`: on a borrow, an item made just for it (Lend to us → New item).
export type LendPick = { itemId: string; count: number; variantId?: string | null; made?: boolean } | { name: string; count: number; imagePath?: string | null };
export type Direction = "out" | "in";
type LendRef = { id: string; direction: Direction };
const directionOf = (d: string): Direction => (d === "in" ? "in" : "out");
export type LendFields = { team: string; lentOn: string; returnBy: string | null; note: string | null; contactId: string | null };

// Items that can't be lent: a fraction item (Raw Stock sheets, pieces) and a PC station (its stock
// is its PCs, which a move would delete).
export async function unlendable(itemIds: string[]): Promise<Map<string, string>> {
  const [cats, rows] = await Promise.all([
    listCategories(),
    itemIds.length ? db.select({ id: inventoryItems.id, name: inventoryItems.name, category: inventoryItems.category, station: inventoryItems.station }).from(inventoryItems).where(inArray(inventoryItems.id, itemIds)) : [],
  ]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = new Map<string, string>();
  for (const id of itemIds) {
    const item = byId.get(id);
    if (!item) out.set(id, "One of those items was deleted.");
    else if (item.station) out.set(id, `${item.name} is a PC station and can't be lent.`);
    else if (getCategory(cats, categoryOf(item, cats))?.sheet) out.set(id, `${item.name} is cut into pieces and can't be lent.`);
  }
  return out;
}

// Whoever takes an item off the shelf, for a system or a team, waits here for the one before: two phones
// each saw the same 10 and both got them (2026-12-28). Not the item's row: parts are locked before items
// everywhere, and a Take for a system writes parts after this.
export async function lockShelf(tx: Tx, itemIds: string[]) {
  for (const id of [...new Set(itemIds)].sort()) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${id}))`);
}

// `exact`: all of each pick, or nothing and why; what systems hold isn't on the shelf. `batchId`: the
// moves' batch, for Take's Undo.
type OutOpts = { exact?: boolean; batchId?: string };

export class NotEnough extends Error {}

async function mustHave(tx: Tx, picks: LendPick[]) {
  const want = picks.filter((p) => "itemId" in p);
  await lockShelf(tx, want.map((p) => p.itemId));
  const { items, usage } = await usageOf(want.map((p) => p.itemId), tx);
  for (const p of want) {
    const item = items.find((i) => i.id === p.itemId);
    if (!item) continue; // deleted meanwhile: nothing of it leaves
    const left = leftOnShelf({ inStock: item.inStock, usage: usage.get(item.id) });
    if (p.count > left) throw new NotEnough(left < 1 ? `No ${item.name} is left on the shelf. Fix the count if that's wrong.` : `Only ${left} × ${item.name} are left on the shelf. Take fewer, or fix the count first.`);
  }
}

// Lent out: takes each pick off the shelf and puts it on the lend. Only what was actually there
// leaves (moveStock never goes below zero). Borrowed: puts each pick on the shelf. An item already
// out on this lend just grows. Returns how many items went.
async function takeOut(tx: Tx, lend: LendRef, picks: LendPick[], ctx: MoveCtx, opts: OutOpts = {}): Promise<number> {
  const lendId = lend.id;
  const inward = lend.direction === "in";
  if (opts.exact && !inward) await mustHave(tx, picks);
  let taken = 0;
  for (const pick of picks) {
    if ("name" in pick) {
      await tx.insert(lendItems).values({ lendId, itemId: null, name: pick.name, imagePath: pick.imagePath ?? null, count: pick.count });
      taken++;
      continue;
    }
    const batchId = opts.batchId ?? randomUUID();
    await moveStock(tx, { itemId: pick.itemId, delta: inward ? pick.count : -pick.count, reason: inward ? "borrowed" : "lent", variantId: pick.variantId }, { ...ctx, batchId });
    // What moved, per variant (an item with variants can give from several), so each goes back
    // where it came from. Kept as a negative delta either way: the count is -delta.
    const moves = await tx.select({ delta: inventoryMoves.delta, variantId: inventoryMoves.variantId }).from(inventoryMoves).where(and(eq(inventoryMoves.batchId, batchId), eq(inventoryMoves.itemId, pick.itemId)));
    const out = moves.filter((m) => (inward ? m.delta > 0 : m.delta < 0)).map((m) => ({ ...m, delta: -Math.abs(m.delta) }));
    const made = "made" in pick && !!pick.made;
    if (!out.length) continue;
    const open = await tx
      .select()
      .from(lendItems)
      .where(and(eq(lendItems.lendId, lendId), eq(lendItems.itemId, pick.itemId), isNull(lendItems.returnedAt)))
      .for("update");
    for (const m of out) {
      const variantId = m.variantId ?? null;
      const row = open.find((r) => r.variantId === variantId);
      if (row) await tx.update(lendItems).set({ count: row.count - m.delta, ...(made && { madeForIt: true }) }).where(eq(lendItems.id, row.id));
      else await tx.insert(lendItems).values({ lendId, itemId: pick.itemId, count: -m.delta, variantId, madeForIt: made });
    }
    taken++;
  }
  return taken;
}

export class NothingToLend extends Error {
  constructor() {
    super("None of those items has anything on the shelf to lend.");
  }
}

export async function createLend(fields: LendFields, picks: LendPick[], ctx: MoveCtx & { memberId: string }, direction: Direction = "out", kind: LendKind = "team", opts: OutOpts = {}) {
  return db.transaction(async (tx) => {
    const [lend] = await tx.insert(lends).values({ ...fields, direction, kind, createdBy: ctx.memberId }).returning({ id: lends.id });
    const taken = await takeOut(tx, { id: lend.id, direction }, picks, ctx, opts);
    // Nothing was on the shelf: no empty lend is left behind.
    if (!taken) throw new NothingToLend();
    return { id: lend.id, taken };
  });
}

export async function addToLend(lendId: string, picks: LendPick[], ctx: MoveCtx, opts: OutOpts = {}) {
  return db.transaction(async (tx) => {
    const [lend] = await tx.select({ id: lends.id, direction: lends.direction }).from(lends).where(eq(lends.id, lendId)).for("update");
    if (!lend) return null;
    return takeOut(tx, { id: lend.id, direction: directionOf(lend.direction) }, picks, ctx, opts);
  });
}

export async function updateLend(lendId: string, fields: LendFields) {
  const rows = await db.update(lends).set(fields).where(eq(lends.id, lendId)).returning({ id: lends.id });
  return rows.length > 0;
}

// Puts one lent item (or, without `itemRowId`, everything still out on the lend) back on the
// shelf, on the variant it came off. On a borrow it gives them back instead: off the shelf. Only
// what the shelf has can leave; with `split` the rest stays on the borrow, still owed (`short`).
// `amount` (one item only) returns just that many: the row splits into a returned row and the rest,
// still out (Harel, 2026-12-17).
export async function returnLent(tx: Tx, lendId: string, itemRowId: string | null, ctx: MoveCtx, { split = false, amount }: { split?: boolean; amount?: number } = {}) {
  const [lend] = await tx.select({ direction: lends.direction }).from(lends).where(eq(lends.id, lendId));
  const inward = lend?.direction === "in";
  const rows = await tx
    .select()
    .from(lendItems)
    .where(and(eq(lendItems.lendId, lendId), isNull(lendItems.returnedAt), itemRowId ? eq(lendItems.id, itemRowId) : undefined))
    .orderBy(asc(lendItems.createdAt))
    .for("update");
  let short = 0;
  const returned = randomUUID(); // one batch for everything coming back (undo takes it all back)
  for (const row of rows) {
    const take = itemRowId && amount !== undefined && amount > 0 ? Math.min(amount, row.count) : row.count;
    let gone = take;
    if (row.itemId && !inward) await moveStock(tx, { itemId: row.itemId, delta: take, reason: "returned", variantId: row.variantId }, { ...ctx, batchId: returned });
    if (row.itemId && inward) {
      const batchId = randomUUID();
      await moveStock(tx, { itemId: row.itemId, delta: -take, reason: "gave_back", variantId: row.variantId }, { ...ctx, batchId });
      const moves = await tx.select({ delta: inventoryMoves.delta }).from(inventoryMoves).where(eq(inventoryMoves.batchId, batchId));
      const left = -moves.reduce((n, m) => n + Math.min(m.delta, 0), 0);
      // What left is given back; the rest stays on the borrow, still owed to the team.
      if (split && left < take) {
        short += take - left;
        gone = left;
      }
    }
    if (gone <= 0) continue;
    if (gone >= row.count) {
      await tx.update(lendItems).set({ returnedAt: new Date() }).where(eq(lendItems.id, row.id));
      continue;
    }
    await tx.update(lendItems).set({ count: row.count - gone }).where(eq(lendItems.id, row.id));
    await tx.insert(lendItems).values({ lendId, itemId: row.itemId, name: row.name, imagePath: row.imagePath, count: gone, variantId: row.variantId, madeForIt: row.madeForIt, returnedAt: new Date() });
  }
  return { count: rows.length, short };
}

// Items made just for a borrow (Lend to us → New item) that are now all given back and at 0 on
// the shelf: the team picks keep at 0 or delete (Harel, 2026-12-17).
export async function borrowLeftovers(lendId: string): Promise<{ id: string; name: string }[]> {
  const made = await db
    .selectDistinct({ id: inventoryItems.id, name: inventoryItems.name, inStock: inventoryItems.inStock })
    .from(lendItems)
    .innerJoin(inventoryItems, eq(inventoryItems.id, lendItems.itemId))
    .where(and(eq(lendItems.lendId, lendId), eq(lendItems.madeForIt, true)));
  const empty = made.filter((m) => m.inStock <= 0);
  if (!empty.length) return [];
  const open = await db
    .select({ itemId: lendItems.itemId })
    .from(lendItems)
    .where(and(inArray(lendItems.itemId, empty.map((m) => m.id)), isNull(lendItems.returnedAt)));
  const still = new Set(open.map((o) => o.itemId));
  return empty.filter((m) => !still.has(m.id)).map(({ id, name }) => ({ id, name }));
}

// The leftover's answer. Keep: it stays at 0 and isn't asked about again. Delete: its borrow rows
// keep its name (as custom parts) and the item goes to Recently deleted.
export async function settleLeftover(itemId: string, keep: boolean, memberId: string) {
  return db.transaction(async (tx) => {
    const [item] = await tx.select({ id: inventoryItems.id, name: inventoryItems.name }).from(inventoryItems).where(eq(inventoryItems.id, itemId)).for("update");
    if (!item) return false;
    const [made] = await tx.select({ id: lendItems.id }).from(lendItems).where(and(eq(lendItems.itemId, itemId), eq(lendItems.madeForIt, true))).limit(1);
    if (!made) return false;
    if (keep) {
      await tx.update(lendItems).set({ madeForIt: false }).where(eq(lendItems.itemId, itemId));
      return true;
    }
    await tx.update(lendItems).set({ itemId: null, name: item.name, madeForIt: false }).where(eq(lendItems.itemId, itemId));
    await deleteToTrash(tx, { kind: "item", label: item.name, root: inventoryItems, where: eq(inventoryItems.id, itemId), memberId });
    return true;
  });
}

// A returned item's Back to lent (Harel, 2026-12-04): it leaves the shelf again onto the same lend,
// as much as the shelf has. Nothing there: refused, and the item stays returned.
export async function lendAgain(lendId: string, itemRowId: string, ctx: MoveCtx) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(lendItems)
      .where(and(eq(lendItems.id, itemRowId), eq(lendItems.lendId, lendId), isNotNull(lendItems.returnedAt)))
      .for("update");
    if (!row) return false;
    if (!row.itemId) {
      await tx.update(lendItems).set({ returnedAt: null }).where(eq(lendItems.id, row.id));
      return true;
    }
    const [lend] = await tx.select({ direction: lends.direction }).from(lends).where(eq(lends.id, lendId));
    await tx.delete(lendItems).where(eq(lendItems.id, row.id));
    const pick = { itemId: row.itemId, count: row.count, variantId: row.variantId, made: row.madeForIt };
    if (!(await takeOut(tx, { id: lendId, direction: directionOf(lend?.direction ?? "out") }, [pick], ctx))) throw new NothingToLend();
    return true;
  });
}

// An item's × on the open lend (Harel, 2026-12-04): it leaves the lend. Still out, it goes back
// on the shelf first; a lend left with no items goes too. Returns null when the row is gone, else
// whether the lend went with it.
export async function removeLent(lendId: string, itemRowId: string, ctx: MoveCtx) {
  return db.transaction(async (tx) => {
    const [lend] = await tx.select({ id: lends.id }).from(lends).where(eq(lends.id, lendId)).for("update");
    if (!lend) return null;
    const [row] = await tx.select({ id: lendItems.id, imagePath: lendItems.imagePath }).from(lendItems).where(and(eq(lendItems.id, itemRowId), eq(lendItems.lendId, lendId)));
    if (!row) return null;
    await returnLent(tx, lendId, itemRowId, ctx);
    await tx.delete(lendItems).where(eq(lendItems.id, itemRowId));
    const [left] = await tx.select({ id: lendItems.id }).from(lendItems).where(eq(lendItems.lendId, lendId)).limit(1);
    if (!left) await tx.delete(lends).where(eq(lends.id, lendId));
    // The caller deletes a custom part's photo once this commits.
    return { lendGone: !left, imagePath: row.imagePath };
  });
}

// Take's Undo on a lend: what that one Take (`batchId`) put on it comes off again and back on the shelf,
// and a lend left empty goes. False when some of it was returned or removed since: nothing changes.
export async function undoTaken(lendId: string, batchId: string, ctx: MoveCtx & { memberId: string }) {
  return db.transaction(async (tx) => {
    const [lend] = await tx.select({ id: lends.id }).from(lends).where(eq(lends.id, lendId)).for("update");
    const moves = await tx
      .select()
      .from(inventoryMoves)
      .where(and(eq(inventoryMoves.batchId, batchId), eq(inventoryMoves.reason, "lent"), eq(inventoryMoves.memberId, ctx.memberId)));
    if (!lend || !moves.length) return false;
    const open = await tx.select().from(lendItems).where(and(eq(lendItems.lendId, lendId), isNull(lendItems.returnedAt))).for("update");
    const rows = moves.map((m) => ({ row: open.find((r) => r.itemId === m.itemId && r.variantId === m.variantId), n: -m.delta }));
    if (rows.some(({ row, n }) => !row || row.count < n)) return false;
    for (const { row, n } of rows) {
      if (row!.count === n) await tx.delete(lendItems).where(eq(lendItems.id, row!.id));
      else await tx.update(lendItems).set({ count: row!.count - n }).where(eq(lendItems.id, row!.id));
    }
    await undoMoves(tx, batchId, { ...ctx, batchId: randomUUID() });
    const [left] = await tx.select({ id: lendItems.id }).from(lendItems).where(eq(lendItems.lendId, lendId)).limit(1);
    if (!left) await tx.delete(lends).where(eq(lends.id, lendId));
    return true;
  });
}

// A custom part's photo, added or changed on the open lend. Returns the photo it replaced (or null),
// or false when the row isn't a custom part on this lend.
export async function setLentPhoto(lendId: string, itemRowId: string, key: string) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ imagePath: lendItems.imagePath })
      .from(lendItems)
      .where(and(eq(lendItems.id, itemRowId), eq(lendItems.lendId, lendId), isNull(lendItems.itemId)))
      .for("update");
    if (!row) return false as const;
    await tx.update(lendItems).set({ imagePath: key }).where(eq(lendItems.id, itemRowId));
    return row.imagePath;
  });
}

// A lend made by mistake: whatever is still out goes back on the shelf, then the lend is gone.
export async function deleteLend(lendId: string, ctx: MoveCtx) {
  return db.transaction(async (tx) => {
    const [lend] = await tx.select({ id: lends.id }).from(lends).where(eq(lends.id, lendId)).for("update");
    if (!lend) return false;
    await returnLent(tx, lendId, null, ctx);
    await tx.delete(lends).where(eq(lends.id, lendId));
    return true;
  });
}
