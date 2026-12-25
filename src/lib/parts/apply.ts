import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { BEFORE_IN_ROUTE, COTS_ARRIVED, COTS_DEFAULT_STATUS, COTS_IN_ROUTE, COTS_IN_STOCK, COTS_RELEASED, ORDER_STATUSES, cotsStatusOf } from "@/config/cots";
import { restockShort, usageOf } from "@/lib/data/inventory";
import { isAreaInStock, isFabFinished } from "@/lib/fab";
import { arrives } from "@/lib/seen";
import { fillCardFromItem, pushCardToItem } from "@/lib/inventory/cotsSync";
import { normName, onshapeKeyOf } from "@/lib/inventory/match";
import { createItem } from "@/lib/inventory/create";
import { moveStock, type MoveCtx } from "@/lib/inventory/moves";
import { groupSameCots, orderTitle } from "@/lib/cots";
import { guessCategory } from "@/config/inventory";
import { isBought, isMidQa, orderStatus, releasedAfterQa } from "@/lib/status";
import { isReleaseMove, lockRelease } from "@/lib/versions/release";
import { currentVisit } from "@/lib/visits";
import { partEvents, type PartEvent } from "@/lib/push/partEvents";
import { pushPartEventsLater } from "@/lib/push/events";
import { planPartUpdate, type PartChanges, type Plan } from "./changes";
import { recordOrderHistory } from "./orderHistory";

const { parts, partHistory, inventoryItems, inventoryCategories, inventoryMoves, groupMembers, partGroups } = schema;
const ORDERING = ORDER_STATUSES.filter((s) => s !== COTS_IN_STOCK) as string[];
// Before the order was placed: the amount still follows the need (Harel, 2026-11-24).
const BEFORE_ORDER = new Set<string>([COTS_DEFAULT_STATUS, COTS_RELEASED, ...BEFORE_IN_ROUTE]);
const DAY_MS = 24 * 60 * 60 * 1000;

// In Stock on the COTS page (a part bought as its Process 1 too, Harel 2026-11-20).
const inStockNow = (p: typeof parts.$inferSelect) => isBought(p) && orderStatus(p) === COTS_IN_STOCK;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Ctx = {
  memberId: string | null;
  via: "ui" | "sync" | "mcp";
  batchId?: string; // to know the batch before it runs; a new one by default
  // false when the caller already moved the stock itself (the COTS card's − / +).
  receive?: boolean;
  // Runs in the same transaction for each part that changed (To Review records its rows here).
  afterEach?: (tx: Tx, row: typeof parts.$inferSelect, plan: Plan) => Promise<void>;
  // Leaves a part alone unless its locked, current row passes (a change meant for a status it had).
  onlyIf?: (row: typeof parts.$inferSelect) => boolean;
  // The caller's transaction, so its own writes and these changes save or fail together.
  tx?: Tx;
  // Plans each locked row instead of planPartUpdate (undo writes stored values back as they were,
  // without the status rules), so the side effects below still follow the change.
  plan?: (row: typeof parts.$inferSelect) => Plan;
  // Trims each part's changes against its locked, current row before they're planned.
  adjust?: (row: typeof parts.$inferSelect, changes: PartChanges) => PartChanges;
};

// Applies the same changes to each part in one transaction and records every field change in
// part_history under one batch id, so the batch can be undone together. Returns the batch id
// and how many parts actually changed.
export function applyPartChanges(
  partIds: string[],
  changes: PartChanges,
  ctx: Ctx,
) {
  return applyEachPartChanges(
    partIds.map((id) => ({ id, changes })),
    ctx,
  );
}

// The same, with different changes per part (a merged row's edit fanned out to its members).
export async function applyEachPartChanges(
  edits: { id: string; changes: PartChanges }[],
  ctx: Ctx,
): Promise<{ batchId: string; changed: number }> {
  const batchId = ctx.batchId ?? randomUUID();
  if (!edits.length) return { batchId, changed: 0 };
  const byId = new Map(edits.map((e) => [e.id, e.changes]));
  const fromItem = ctx.via === "sync" ? new Map<string, PartChanges>() : await linkedItemSetup(edits.map((e) => e.changes));
  // Changes made from a page belong to that page visit (Recent actions on the dashboard).
  const visit = ctx.via === "ui" ? await currentVisit() : null;
  // Parts that reached Ready for QA or whose order arrived: notifications once it's saved.
  const events: PartEvent[] = [];

  const run = async (tx: Tx) => {
    // Locked in id order, so two bulk edits over the same parts wait for each other instead of deadlocking.
    const rows = await tx.select().from(parts).where(inArray(parts.id, [...byId.keys()])).orderBy(asc(parts.id)).for("update");
    let changed = 0;
    // A plain edit (a made part, nothing linked, no release) touches only its own row and its
    // history: those wait here and go out together, a few queries for a whole bulk edit instead of
    // two per part. Anything else first sends what's waiting, so it reads the parts as before.
    const now = new Date();
    const waiting = new Map<string, { values: Partial<typeof parts.$inferInsert>; ids: string[] }>();
    const waitingHistory: (typeof partHistory.$inferInsert)[] = [];
    // Items made for arrivals in this run, so one card's parts (spread over systems) share one.
    const madeHere: Made[] = [];
    const flush = async () => {
      for (const { values, ids } of waiting.values()) await tx.update(parts).set(values).where(inArray(parts.id, ids));
      waiting.clear();
      for (let i = 0; i < waitingHistory.length; i += 1000) await tx.insert(partHistory).values(waitingHistory.slice(i, i + 1000));
      waitingHistory.length = 0;
    };
    for (const row of rows) {
      if (ctx.onlyIf && !ctx.onlyIf(row)) continue;
      const own = byId.get(row.id)!;
      // Linking an item sets the part's type from the item's group; what the edit says itself wins.
      const extra = own.inventoryItemId && row.classification !== "external" ? fromItem.get(own.inventoryItemId) : undefined;
      const merged = extra ? { ...extra, ...own } : own;
      const input = ctx.plan ? merged : ctx.adjust ? ctx.adjust(row, merged) : merged;
      let plan = ctx.plan ? ctx.plan(row) : planPartUpdate(row, input, ctx.via);
      // Ordered (audit 2026-11-25, ORD-3): a linked COTS card going In Route (or straight to
      // Arrived) with no typed amount keeps the amount it was bought at, so what arrives is what
      // was bought, not the need on the day it arrives. In the plan, so Undo takes it back.
      if (!ctx.plan && input.orderQty === undefined && row.orderQty == null && plan.set.designState !== undefined) {
        const planned = { ...row, ...plan.set };
        const to = cotsStatusOf(planned.designState);
        if (planned.classification === "cots" && planned.inventoryItemId && (to === COTS_IN_ROUTE || to === COTS_ARRIVED) && BEFORE_ORDER.has(cotsStatusOf(row.designState))) {
          await flush();
          plan = planPartUpdate(row, { ...input, orderQty: await amountToOrder(tx, planned) }, ctx.via);
        }
      }
      // An order with no inventory item arrived (Harel, 2026-12-21: "once ordered and arrived its
      // added to inventory"): the part becomes an item of its own (or joins the one its merged order
      // line or spare family already has), linked in this same write so it's in part_history like
      // any link, and what arrived is that item's stock (received below).
      let linkedOnArrival = false;
      if (!ctx.plan && ctx.receive !== false && !own.fromShelfPrompt && !own.fromStock && plan.set.designState === COTS_IN_STOCK && ORDERING.includes(cotsStatusOf(row.designState))) {
        const planned = { ...row, ...plan.set };
        if (planned.classification === "cots" && !planned.inventoryItemId) {
          await flush();
          const itemId = await itemForArrival(tx, planned, madeHere, { memberId: ctx.memberId, via: ctx.via, batchId });
          if (itemId) {
            plan = planPartUpdate(row, { ...input, inventoryItemId: itemId }, ctx.via);
            linkedOnArrival = plan.set.inventoryItemId === itemId;
          }
        }
      }
      const { set, history } = plan;
      if (!history.length) continue;
      changed++;
      // An order arrived: a linked COTS part going from the Order List to In Stock adds what the
      // shelf was missing for it to its item's stock (nothing when the shelf already had it).
      const after = { ...row, ...set };
      // Undo puts back what was; it tells nobody anything new.
      if (!ctx.plan) events.push(...partEvents(row, after, { counted: !!(own.fromStock || own.fromShelfPrompt) }));
      // Approved at QA for its next process: it leaves its Shop Fab batch (Harel, 2026-11-20).
      const backFromQa = isMidQa(row) && releasedAfterQa(after);
      const plain = !ctx.afterEach && !backFromQa && !isBought(row) && !isBought(after) && !set.inventoryItemId && !isReleaseMove(row, after);
      if (!plain) await flush(); // what follows may read other parts (the shelf's count below)
      let received = 0;
      if (
        ctx.receive !== false &&
        !own.fromShelfPrompt &&
        // Counted In Stock from the shelf (the card's stock count): nothing arrived (BOM-9).
        !own.fromStock &&
        after.classification === "cots" &&
        after.inventoryItemId &&
        set.designState === COTS_IN_STOCK &&
        ORDERING.includes(cotsStatusOf(row.designState))
      ) {
        // What was ordered arrives (orderAmount in lib/cots.ts): the amount typed on the order
        // pages or kept when it went In Route, else what it would order now.
        // A part that had no item ordered what its card showed then (orderAmount with no shelf).
        received = after.orderQty ?? (linkedOnArrival ? Math.max(0, row.quantity - row.stockCount) : await amountToOrder(tx, after));
      }
      // Taken back out of In Stock to an ordering status within a day (a mis-tap): what it added
      // to the shelf goes back, so the real arrival later doesn't add it twice (ORD-4). Undo
      // (ctx.plan) reverses its own batch's moves itself.
      const takeBack =
        !ctx.plan &&
        ctx.receive !== false &&
        set.designState !== undefined &&
        row.classification === "cots" &&
        row.inventoryItemId &&
        cotsStatusOf(row.designState) === COTS_IN_STOCK &&
        cotsStatusOf(after.designState) !== COTS_IN_STOCK &&
        row.cotsInStockAt &&
        now.getTime() - row.cotsInStockAt.getTime() < DAY_MS
          ? await receiptOf(tx, row.id)
          : [];
      const values = {
        ...set,
        // Made parts carry when they were finished (a factory's or printer's part: when it reached In Stock);
        // a part sent back to work loses it.
        fabFinishedAt: isFabFinished({ ...row, ...set }) || isAreaInStock({ ...row, ...set }) ? (row.fabFinishedAt ?? now) : null,
        // A COTS part keeps when it arrived while it stays In Stock; leaving In Stock un-clears it.
        ...(inStockNow(after) ? { cotsInStockAt: row.cotsInStockAt ?? now } : { cotsInStockAt: null, cotsClearedAt: null }),
        // Arriving in a page's list (Released, In process, the Order List...) makes it glow there
        // for members who haven't opened that page since (src/lib/seen.ts).
        ...(arrives(row, after) && { stageAt: now }),
        lastModifiedAt: now,
        lastModifiedBy: ctx.memberId,
      };
      const historyRows = history.map((h) => ({
        partId: row.id,
        field: h.field,
        oldValue: h.oldValue,
        newValue: h.newValue,
        memberId: ctx.memberId,
        via: ctx.via,
        batchId,
        visitId: visit?.id,
        page: visit?.page,
      }));
      if (plain) {
        // Parts given the very same values share one update.
        const key = JSON.stringify(values);
        const group = waiting.get(key);
        if (group) group.ids.push(row.id);
        else waiting.set(key, { values, ids: [row.id] });
        waitingHistory.push(...historyRows);
        continue;
      }
      await tx.update(parts).set(values).where(eq(parts.id, row.id));
      await tx.insert(partHistory).values(historyRows);
      // A COTS order went In Route, arrived, or was taken back: its Order History card follows.
      if (set.designState !== undefined && !own.fromShelfPrompt) await recordOrderHistory(tx, row, after);
      // Sent to fab: To Fab keeps this state until the part is released again (plan/fab-version-lock.md).
      if (isReleaseMove(row, after)) await lockRelease(tx, after, { memberId: ctx.memberId, batchId });
      if (backFromQa) {
        const batches = tx.select({ id: partGroups.id }).from(partGroups).where(isNotNull(partGroups.machine));
        await tx.delete(groupMembers).where(and(eq(groupMembers.partId, row.id), inArray(groupMembers.groupId, batches)));
      }
      if (received) await moveStock(tx, { itemId: after.inventoryItemId!, delta: received, reason: "received", partId: row.id }, { memberId: ctx.memberId, via: ctx.via, batchId });
      // The card's own stock count (what it had before the order) is on the shelf too now: a
      // linked card reads its stock from the item. Counted, so a take-back (ORD-4) leaves it.
      if (linkedOnArrival && row.stockCount > 0) await moveStock(tx, { itemId: after.inventoryItemId!, delta: row.stockCount, reason: "counted", partId: row.id }, { memberId: ctx.memberId, via: ctx.via, batchId });
      for (const m of takeBack) await moveStock(tx, { itemId: m.itemId, delta: -m.delta, reason: "counted", partId: row.id, variantId: m.variantId }, { memberId: ctx.memberId, via: ctx.via, batchId });
      if (set.inventoryItemId) {
        // A made part's material item (a plate it's cut from) isn't the part: only COTS links teach
        // the item a name and an Onshape part.
        if (after.classification === "cots") await rememberLink(tx, set.inventoryItemId, row);
        await fillCardFromItem(tx, after, set.inventoryItemId);
      }
      // Onshape sync doesn't touch the COTS fields; an edit by a member or AI reaches the item.
      if (ctx.via !== "sync") await pushCardToItem(tx, row, after, { memberId: ctx.memberId, via: ctx.via, batchId });
      await ctx.afterEach?.(tx, row, plan);
    }
    await flush();
    return { batchId, changed };
  };
  const result = await (ctx.tx ? run(ctx.tx) : db.transaction(run));
  pushPartEventsLater(events, ctx.memberId);
  return result;
}

// How many a linked COTS card orders right now (orderAmount in lib/cots.ts without a typed
// amount): for a card Inventory sent to refill the shelf, what the item still misses of its whole
// need less what the robots' own cards already order; else what the shelf misses for the part.
export async function amountToOrder(tx: Tx, part: typeof parts.$inferSelect): Promise<number> {
  const itemId = part.inventoryItemId!;
  const { usage, items } = await usageOf([itemId], tx);
  const u = usage.get(itemId);
  if (part.restock) return items[0] ? restockShort(items[0], u?.need ?? 0, u?.onOrder ?? 0) : 0;
  return Math.max(0, part.quantity - (u?.coveredOf.get(part.id) ?? 0));
}

export type Made = { part: typeof parts.$inferSelect; itemId: string };

// The item a COTS part with no item becomes when its order arrives (Harel, 2026-12-21). Never the
// nearest item on the shelf: the item its merged order line or its spare family (spare_of) already
// has, else the one made for the same card earlier in this run, else a new item from the part
// (its order name, product links, price, category and Onshape part, so auto-link links the same
// part next time; with no photo of its own the item shows the part's picture). Null for Raw
// Stock: a plate or tube is a material the team cuts parts from, never the part itself.
export async function itemForArrival(tx: Tx, part: typeof parts.$inferSelect, made: Made[], ctx: MoveCtx): Promise<string | null> {
  const family = [
    part.orderMerge ? eq(parts.orderMerge, part.orderMerge) : undefined,
    part.spareOf ? eq(parts.id, part.spareOf) : undefined,
    part.spareOf ? eq(parts.spareOf, part.spareOf) : undefined,
    eq(parts.spareOf, part.id),
  ].filter((w) => w !== undefined);
  const [kin] = await tx
    .select({ itemId: parts.inventoryItemId })
    .from(parts)
    .where(and(or(...family), ne(parts.id, part.id), eq(parts.classification, "cots"), isNotNull(parts.inventoryItemId)))
    .limit(1);
  if (kin?.itemId) return kin.itemId;
  const same = made.find((m) => groupSameCots([m.part, part]).length === 1);
  if (same) return same.itemId;
  const cats = await tx.select({ id: inventoryCategories.id, group: inventoryCategories.group, sheet: inventoryCategories.sheet, defaultLocationId: inventoryCategories.defaultLocationId }).from(inventoryCategories);
  // Its own category, else one its name gives; never cotsCategoryOf's last-resort fallback (the
  // last category, which put arrivals among the PC stations): unset, the shelf guesses it later.
  const ids = cats.map((c) => c.id);
  const named = [part.displayName, part.onshapeName, part.material].filter(Boolean).join(" ");
  const catId = part.cotsCategory && ids.includes(part.cotsCategory) ? part.cotsCategory : guessCategory(named, ids);
  const cat = cats.find((c) => c.id === catId);
  if (cat && (cat.group === "consumables" || cat.sheet)) return null;
  const itemId = await createItem(
    tx,
    {
      name: orderTitle(part),
      category: cat?.id ?? null,
      cotsLinks: part.cotsLinks,
      price: part.unitPrice,
      onshapeKey: onshapeKeyOf(part),
      locationId: cat?.defaultLocationId ?? null,
    },
    0,
    ctx,
  );
  made.push({ part, itemId });
  return itemId;
}

// The stock a part's arrival added: the "received" moves of the batch that last set its status
// (In Stock), less any already taken back.
async function receiptOf(tx: Tx, partId: string) {
  const [last] = await tx
    .select({ batchId: partHistory.batchId })
    .from(partHistory)
    .where(and(eq(partHistory.partId, partId), eq(partHistory.field, "designState")))
    .orderBy(desc(partHistory.at))
    .limit(1);
  if (!last) return [];
  return tx
    .select({ itemId: inventoryMoves.itemId, delta: inventoryMoves.delta, variantId: inventoryMoves.variantId })
    .from(inventoryMoves)
    .where(and(eq(inventoryMoves.partId, partId), eq(inventoryMoves.batchId, last.batchId), eq(inventoryMoves.reason, "received"), sql`${inventoryMoves.delta} > 0`));
}

// What linking a part to each item in these edits sets besides the link (Harel, 2026-10-31): a Raw
// Stock item is a material, so the part is made in-house from it; a COTS, Hardware or Electrical
// item is the part itself, so the part is COTS of that category. Edits that set the type
// themselves are left alone.
async function linkedItemSetup(changes: PartChanges[]): Promise<Map<string, PartChanges>> {
  const ids = [...new Set(changes.filter((c) => c.inventoryItemId && c.classification === undefined).map((c) => c.inventoryItemId!))];
  const out = new Map<string, PartChanges>();
  if (!ids.length) return out;
  const items = await db
    .select({ id: inventoryItems.id, name: inventoryItems.name, category: inventoryItems.category, group: inventoryCategories.group })
    .from(inventoryItems)
    .leftJoin(inventoryCategories, eq(inventoryCategories.id, inventoryItems.category))
    .where(inArray(inventoryItems.id, ids));
  for (const i of items) {
    if (i.group === "consumables") out.set(i.id, { classification: "inhouse", material: i.name });
    else if (i.group === "cots" || i.group === "hardware" || i.group === "electrical") out.set(i.id, { classification: "cots", cotsCategory: i.category });
  }
  return out;
}

// A part was linked to an item: the item remembers the part's Onshape library part (new BOM parts
// with it are linked on sync) and its name, for later match suggestions.
async function rememberLink(tx: Tx, itemId: string, part: typeof parts.$inferSelect) {
  const [item] = await tx.select().from(inventoryItems).where(eq(inventoryItems.id, itemId));
  if (!item) return;
  const key = onshapeKeyOf(part);
  const name = part.displayName ?? part.onshapeName;
  const known = [item.name, ...item.aliases].map(normName);
  const aliases = name && !known.includes(normName(name)) ? [...item.aliases, name].slice(-20) : item.aliases;
  if ((item.onshapeKey || !key) && aliases === item.aliases) return;
  await tx.update(inventoryItems).set({ onshapeKey: item.onshapeKey ?? key, aliases }).where(eq(inventoryItems.id, itemId));
}
