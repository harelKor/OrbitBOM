import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { LendKind } from "@/db/schema";
import { COTS_IN_STOCK } from "@/config/cots";
import { isPrototypes } from "@/config/robotKinds";
import { usageOf } from "@/lib/data/inventory";
import { applyEachPartChanges } from "@/lib/parts/apply";
import { CREATED } from "@/lib/parts/undo";
import { currentVisit } from "@/lib/visits";
import { addToLend, createLend, lockShelf, unlendable } from "./lends";
import { categoryOf, getCategory } from "./categories";
import { elsewhere, heldUnits, type DrawerAnswer } from "./counting";
import { countVariant, setStock, type MoveCtx } from "./moves";
import { leftOnShelf, planTake, takenOfTheirs } from "./takePlan";

// Take (Harel, 2026-12-27): parts leave the shelf in a few taps, and say where they went.
// For a system: they're on its BOM as In Stock. The item's count keeps them, held by that system,
// like any BOM part's (lib/inventory/usage.ts); taking them off it too would count them twice.
// For a team or anything else: a lend, which does leave the count and comes back with Return.

const { inventoryItems, lends, lendItems, parts, partHistory, robots, systems } = schema;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type TakeTo =
  | { kind: "system"; id: string }
  | { kind: "prototype"; robotId: string; name: string } // makes it
  | { kind: "lend"; id: string }
  | { kind: LendKind; name: string }; // makes it, or joins the open one with that name
// What the toast's Undo takes back: the BOM edit, or what went on a lend.
export type TakeUndo = { batchId: string; lendId?: string };
// What a member counted in the drawer, the one way a typed count is saved. The item's count also holds
// what systems have, so the units of theirs that aren't in the drawer are added here, read after any Take
// before it (Harel, 2026-12-29). Without it a stocktake read as a shortage, and was ordered. Units that
// still lie in the drawer were counted already: `answer` is what the member said of each system's
// (counting.ts), anything it doesn't name as the app knows it (Harel, 2026-12-31).
// `variantId`: an item with variants is counted one condition at a time; `heldIn` is the condition the
// systems' units are of.
export async function countShelf(tx: Tx, itemId: string, inDrawer: number, ctx: MoveCtx, told: { answer?: DrawerAnswer; variantId?: string; heldIn?: string } = {}) {
  await lockShelf(tx, [itemId]);
  const { items, usage, cats } = await usageOf([itemId], tx);
  const sheet = !!items[0] && !!getCategory(cats, categoryOf(items[0], cats))?.sheet;
  const units = heldUnits({ sheet, usage: usage.get(itemId) });
  const away = elsewhere(units, told.answer);
  if (told.variantId) return countVariant(tx, itemId, told.variantId, inDrawer, { any: units.length > 0, away, heldIn: told.heldIn }, ctx);
  return setStock(tx, itemId, inDrawer + away, ctx);
}

// `already`: units the system's BOM had already, so nothing was added for them. `waits`: the line that
// needs more than was taken, and how many it has by now.
export type Taken = { name: string; place: string; counted: number; already: number; waits?: { taken: number; of: number }; undo: TakeUndo | null };

export class TakeError extends Error {}
// The system's own lines may be the very units being taken: nothing is saved until the member says.
// `more`: the shelf has enough for them to be extra.
export class TakeAsk extends Error {
  constructor(readonly ask: { place: string; already: number; more: boolean }) {
    super("Take needs an answer first.");
  }
}

type Ctx = MoveCtx & { memberId: string; day: string };

export async function takeItem(itemId: string, count: number, to: TakeTo, ctx: Ctx, own?: "same" | "extra"): Promise<Taken> {
  const [item] = await db.select().from(inventoryItems).where(eq(inventoryItems.id, itemId));
  if (!item) throw new TakeError("That item was deleted.");
  if ((await unlendable([itemId])).size) throw new TakeError("Raw stock and PC stations aren't taken this way.");
  if (count > Math.floor(item.inStock)) throw new TakeError(item.inStock < 1 ? "The count says none are left. Fix the count first." : `The count says only ${Math.floor(item.inStock)} are left. Take fewer, or fix the count first.`);
  if (to.kind === "system" || to.kind === "prototype") return db.transaction((tx) => takeToSystem(tx, item, count, to, ctx, own));

  const pick = [{ itemId, count }];
  const batchId = randomUUID();
  const all = { exact: true, batchId }; // all of them or none: "Took 8" is never said of the 2 that were left
  if (to.kind === "lend") {
    const [lend] = await db.select({ team: lends.team, direction: lends.direction }).from(lends).where(eq(lends.id, to.id));
    if (!lend || lend.direction !== "out" || (await addToLend(to.id, pick, ctx, all)) === null) throw new TakeError("That lend was deleted.");
    return { name: item.name, place: lend.team, counted: 0, already: 0, undo: { batchId, lendId: to.id } };
  }
  const [open] = await db
    .select({ id: lends.id })
    .from(lends)
    .innerJoin(lendItems, and(eq(lendItems.lendId, lends.id), isNull(lendItems.returnedAt)))
    .where(and(eq(lends.direction, "out"), eq(lends.kind, to.kind), sql`lower(${lends.team}) = lower(${to.name})`))
    .limit(1);
  const joined = !!open && (await addToLend(open.id, pick, ctx, all)) !== null;
  const lendId = joined ? open.id : (await createLend({ team: to.name, lentOn: ctx.day, returnBy: null, note: null, contactId: null }, pick, ctx, "out", to.kind, all)).id;
  return { name: item.name, place: to.name, counted: 0, already: 0, undo: { batchId, lendId } };
}

async function takeToSystem(tx: Tx, item: typeof inventoryItems.$inferSelect, count: number, to: Extract<TakeTo, { kind: "system" | "prototype" }>, ctx: Ctx, own?: "same" | "extra"): Promise<Taken> {
  // The system's row is held, so two phones taking for it at once can't each make a line. Parts are
  // locked before items everywhere else, so the item's row isn't held here.
  let system: { id: string; name: string; retired?: unknown } | undefined;
  if (to.kind === "system") {
    [system] = await tx.select({ id: systems.id, name: systems.name, retired: systems.retired }).from(systems).where(eq(systems.id, to.id)).for("update");
    if (!system) throw new TakeError("That system was deleted.");
  } else {
    const [robot] = await tx.select({ kind: robots.kind }).from(robots).where(eq(robots.id, to.robotId)).for("update");
    if (!isPrototypes(robot?.kind)) throw new TakeError("New prototypes go in a Prototypes project.");
    // The same name again is the same prototype.
    [system] = await tx.select({ id: systems.id, name: systems.name, retired: systems.retired }).from(systems).where(and(eq(systems.robotId, to.robotId), sql`lower(${systems.name}) = lower(${to.name})`)).limit(1);
    system ??= (await tx.insert(systems).values({ robotId: to.robotId, name: to.name }).returning({ id: systems.id, name: systems.name }))[0];
  }
  if (system.retired) throw new TakeError(`${system.name} is retired. Bring it back first, on its page.`);
  // One Take of an item at a time, for any system or team: the second sees what the first took.
  await lockShelf(tx, [item.id]);
  const lines = await tx
    .select({
      id: parts.id,
      quantity: parts.quantity,
      taken: parts.takenQty,
      designState: parts.designState,
      // A line Take made was In Stock from the start; one added by hand and ordered changed status since.
      byTake: sql<boolean>`${parts.isManual} and not exists (select 1 from ${partHistory} where ${partHistory.partId} = ${parts.id} and ${partHistory.field} = 'designState')`,
    })
    .from(parts)
    .where(and(eq(parts.systemId, system.id), eq(parts.inventoryItemId, item.id), eq(parts.classification, "cots"), eq(parts.restock, false), isNull(parts.removedFromCadAt), isNull(parts.spareOf)))
    .orderBy(asc(parts.id));
  const plan = planTake(lines, count, own);
  // What systems hold isn't on the shelf, though the count keeps it: only this system's own arrived units
  // are still there to be taken.
  const { items, usage } = await usageOf([item.id], tx);
  const left = leftOnShelf({ inStock: items[0]?.inStock ?? 0, usage: usage.get(item.id) });
  const same = own === "extra" ? 0 : plan.shelved;
  if (count > left + same) throw new TakeError(left + same < 1 ? "None are left on the shelf: systems have them. Fix the count first." : `Only ${left + same} are left on the shelf, systems have the rest. Take fewer, or fix the count first.`);
  if (plan.already && !own) throw new TakeAsk({ place: system.name, already: plan.already, more: count <= left });
  const batchId = randomUUID();
  const grown = lines.find((l) => l.id === plan.grow);
  const part = lines.find((l) => l.id === plan.part);
  // Every line remembers what left the drawer for it, In Stock ones too.
  const theirs = own === "same" ? takenOfTheirs(lines, plan.shelved) : [];
  await applyEachPartChanges(
    [
      ...plan.fill.map((id) => ({ id, changes: { status: COTS_IN_STOCK, fromShelfPrompt: true as const, takenQty: lines.find((l) => l.id === id)!.quantity } })),
      ...(grown ? [{ id: grown.id, changes: { quantity: grown.quantity + plan.rest, takenQty: grown.quantity + plan.rest } }] : []),
      ...(part ? [{ id: part.id, changes: { add: { takenQty: plan.counted } } }] : []),
      ...theirs.map((l) => ({ id: l.id, changes: { add: { takenQty: l.n } } })),
    ],
    { memberId: ctx.memberId, via: ctx.via, batchId, tx },
  );
  if (plan.rest && !grown) {
    const now = new Date();
    const visit = await currentVisit();
    const [part] = await tx
      .insert(parts)
      .values({
        systemId: system.id,
        isManual: true,
        displayName: item.name,
        classification: "cots",
        classSource: "manual",
        inventoryItemId: item.id,
        cotsLinks: item.cotsLinks,
        unitPrice: item.price,
        quantity: plan.rest,
        takenQty: plan.rest,
        designState: COTS_IN_STOCK,
        // Nothing arrived: it isn't among the orders that just came.
        cotsInStockAt: now,
        cotsClearedAt: now,
        lastModifiedBy: ctx.memberId,
      })
      .returning({ id: parts.id });
    await tx.insert(partHistory).values({ partId: part.id, field: CREATED, oldValue: null, newValue: item.name, memberId: ctx.memberId, via: ctx.via, batchId, visitId: visit?.id, page: visit?.page });
  }
  return {
    name: item.name,
    place: system.name,
    counted: plan.counted,
    already: own === "same" ? plan.already : 0,
    ...(part && { waits: { taken: part.taken + plan.counted, of: part.quantity } }),
    undo: plan.fill.length || plan.rest || part || theirs.length ? { batchId } : null,
  };
}
