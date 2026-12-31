import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { COTS_DEFAULT_STATUS, COTS_IN_STOCK } from "@/config/cots";
import { isPrototypes } from "@/config/robotKinds";
import { db, schema } from "@/db";
import type { Retired } from "@/db/schema";
import { usageOf } from "@/lib/data/inventory";
import { categoryOf, getCategory } from "@/lib/inventory/categories";
import { lockShelf } from "@/lib/inventory/lends";
import { leftOnShelf } from "@/lib/inventory/takePlan";
import { applyEachPartChanges } from "@/lib/parts/apply";
import { applyUndoIn, planUndo } from "@/lib/parts/undo";
import { RefusedError } from "@/lib/refused";
import { giveBack, retireChanges, unitsHeld, whatStops } from "./retirePlan";

// Retire and Bring back (Harel, 2026-12-31). Retire is one batch of part_history like any other edit, so
// Bring back is its undo. Nothing is deleted, and no stock moves: an item's count has always kept the
// units a system holds, so units given back are only no longer held (lib/inventory/usage.ts).

const { groupMembers, partGroups, parts, robots, systems } = schema;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Who = { id: string; name: string };

// The prototype, locked: two phones on it wait for each other.
async function lockPrototype(tx: Tx, systemId: string) {
  const [s] = await tx.select({ name: systems.name, robotId: systems.robotId, retired: systems.retired }).from(systems).where(eq(systems.id, systemId)).for("update");
  const [robot] = s ? await tx.select({ kind: robots.kind }).from(robots).where(eq(robots.id, s.robotId)) : [];
  if (!s || !isPrototypes(robot?.kind)) throw new RefusedError("Unknown prototype.");
  return s;
}
const partsOf = (tx: Tx, systemId: string) => tx.select().from(parts).where(and(eq(parts.systemId, systemId), isNull(parts.removedFromCadAt))).orderBy(asc(parts.id));

// `back`: the bought parts the member ticked as back on the shelf.
export async function retirePrototype(systemId: string, back: string[], member: Who): Promise<{ name: string }> {
  return db.transaction(async (tx) => {
    const s = await lockPrototype(tx, systemId);
    if (s.retired) throw new RefusedError("This prototype is retired already.");
    const rows = await partsOf(tx, systemId);
    const batchId = randomUUID();
    const ticked = new Set(back);
    const stopped: string[] = []; // made parts nobody makes any more
    await applyEachPartChanges(
      rows.flatMap((p) => (whatStops(p) || ticked.has(p.id) ? [{ id: p.id, changes: { status: COTS_DEFAULT_STATUS } }] : [])),
      // Decided on the locked row: a part made since this page loaded stays made. No order arrived or was
      // sent back, so neither the shelf nor Order History moves.
      {
        memberId: member.id,
        via: "ui",
        batchId,
        tx,
        receive: false,
        keepOrder: true,
        adjust: (p) => retireChanges(p, ticked.has(p.id)),
        afterEach: async (_tx, p, plan) => {
          if (p.classification !== "cots" && plan.set.designState === COTS_DEFAULT_STATUS) stopped.push(p.id);
        },
      },
    );
    // They leave their Shop Fab batch or pack, kept here to go back into.
    const inBatch = stopped.length
      ? await tx.select({ groupId: groupMembers.groupId, partId: groupMembers.partId, key: groupMembers.keySnapshot }).from(groupMembers).innerJoin(partGroups, eq(partGroups.id, groupMembers.groupId)).where(and(inArray(groupMembers.partId, stopped), isNotNull(partGroups.machine)))
      : [];
    if (inBatch.length) await tx.delete(groupMembers).where(and(inArray(groupMembers.partId, stopped), inArray(groupMembers.groupId, inBatch.map((g) => g.groupId))));
    const retired: Retired = { at: new Date().toISOString(), by: member.name, batches: [batchId], groups: inBatch };
    await tx.update(systems).set({ retired }).where(eq(systems.id, systemId));
    return { name: s.name };
  });
}

// More of a retired prototype's bought parts are back on the shelf.
export async function putBackOnShelf(systemId: string, ids: string[], member: Who): Promise<void> {
  await db.transaction(async (tx) => {
    const s = await lockPrototype(tx, systemId);
    if (!s.retired) throw new RefusedError("This prototype was brought back.");
    const rows = (await partsOf(tx, systemId)).filter((p) => ids.includes(p.id));
    const batchId = randomUUID();
    const { changed } = await applyEachPartChanges(
      rows.map((p) => ({ id: p.id, changes: giveBack(p) })),
      { memberId: member.id, via: "ui", batchId, tx, receive: false, keepOrder: true, onlyIf: (p) => unitsHeld(p) > 0 },
    );
    if (changed) await tx.update(systems).set({ retired: { ...s.retired, batches: [...s.retired.batches, batchId] } }).where(eq(systems.id, systemId));
  });
}

// `gone`: bought parts whose units are used elsewhere by now; they stay Not Started, to take or order
// again. `kept`: fields edited since it was retired, left as they are.
export async function bringBack(systemId: string, member: Who): Promise<{ name: string; gone: string[]; kept: number }> {
  return db.transaction(async (tx) => {
    const s = await lockPrototype(tx, systemId);
    if (!s.retired) throw new RefusedError("This prototype was brought back.");
    const plan = await planUndo(s.retired.batches);
    let reverts = plan?.reverts ?? [];
    // Each line asks for its units again, one after another, only while the shelf has them.
    const rows = (await partsOf(tx, systemId)).flatMap((row) => {
      const after = { ...row, ...Object.fromEntries(reverts.filter((r) => r.partId === row.id).map((r) => [r.field, r.to])) } as typeof row;
      const units = unitsHeld(after) - unitsHeld(row);
      return units > 0 ? [{ row, units, itemId: after.inventoryItemId! }] : [];
    });
    const gone: string[] = [];
    if (rows.length) {
      const itemIds = [...new Set(rows.map((r) => r.itemId))];
      await lockShelf(tx, itemIds);
      const { items, usage, cats } = await usageOf(itemIds, tx);
      const left = new Map(items.map((i) => [i.id, getCategory(cats, categoryOf(i, cats))?.sheet ? Infinity : leftOnShelf({ inStock: i.inStock, usage: usage.get(i.id) })]));
      const short = new Set<string>();
      for (const { row, units, itemId } of rows) {
        const free = left.get(itemId) ?? 0;
        if (units <= free) left.set(itemId, free - units);
        else {
          short.add(row.id);
          gone.push(items.find((i) => i.id === itemId)?.name ?? row.displayName ?? row.onshapeName ?? "Unnamed part");
        }
      }
      reverts = reverts.filter((r) => !short.has(r.partId));
    }
    // Back into their batches first (the ones still there), so the batches' times see them return.
    const returning = new Set(reverts.filter((r) => r.field === "designState").map((r) => r.partId));
    const was = s.retired.groups.filter((g) => returning.has(g.partId));
    const there = was.length ? new Set((await tx.select({ id: partGroups.id }).from(partGroups).where(inArray(partGroups.id, was.map((g) => g.groupId))).orderBy(asc(partGroups.id)).for("update")).map((g) => g.id)) : new Set<string>();
    const members = was.filter((g) => there.has(g.groupId)).map((g) => ({ groupId: g.groupId, partId: g.partId, keySnapshot: g.key }));
    if (members.length) await tx.insert(groupMembers).values(members).onConflictDoNothing();
    const { kept, applied } = await applyUndoIn(tx, reverts, { memberId: member.id, via: "ui", batchId: randomUUID(), keepOrder: true });
    // In Stock again isn't an order that just came.
    const inStock = applied.filter((r) => r.field === "designState" && r.to === COTS_IN_STOCK).map((r) => r.partId);
    if (inStock.length) await tx.update(parts).set({ cotsClearedAt: new Date() }).where(and(inArray(parts.id, inStock), isNotNull(parts.cotsInStockAt)));
    await tx.update(systems).set({ retired: null }).where(eq(systems.id, systemId));
    return { name: s.name, gone, kept: kept + (plan?.skipped.length ?? 0) };
  });
}
