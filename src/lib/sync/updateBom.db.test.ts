// Runs against a real Postgres when TEST_DATABASE_URL is set. Onshape is replaced by a fake fetch.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

const DID = "0123456789abcdef01234567";
const WID = "89abcdef0123456789abcdef";
const EID = "fedcba9876543210fedcba98";

if (!url) describe.skip("updateBomFromOnshape (database): set TEST_DATABASE_URL", () => {});
else
  describe("updateBomFromOnshape (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.ONSHAPE_TOKEN_KEY = randomBytes(32).toString("base64");
    const { db, schema } = await import("@/db");
    const { and, desc, eq } = await import("drizzle-orm");
    const { encrypt } = await import("@/lib/crypto");
    const { applyPartChanges } = await import("@/lib/parts/apply");
    const { updateBomFromOnshape } = await import("./updateBom");
    const { dismissPart } = await import("@/lib/parts/dismiss");
    const { amountToOrder } = await import("@/lib/parts/orderAmount");
    const { applyUndo, planUndo } = await import("@/lib/parts/undo");

    const headers = [
      { id: "n", name: "Name" },
      { id: "q", name: "Quantity" },
      { id: "m", name: "Material" },
      { id: "p1", name: "Process 1" },
    ];
    const row = (partId: string, name: string, qty: number, p1: string | null = "CNC") => ({
      itemSource: { documentId: DID, elementId: "studio", partId, wvmType: "w", wvmId: WID },
      headerIdToValue: { n: name, q: qty, m: { displayName: "Aluminum - 6061" }, p1 },
    });

    let bomRows: unknown[] = [];
    let microversion = "mv1";
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (input: string) => {
      calls.push(input);
      const body = input.includes("currentmicroversion") ? { microversion } : input.includes("/parts/d/") ? [] : { headers, rows: bomRows };
      return new Response(JSON.stringify(body), { status: 200 });
    });

    const userId = randomUUID();
    const [member] = await db
      .insert(schema.members)
      .values({ userId, email: `${userId}@t.org`, name: "Sync Tester", onshapeConnected: true })
      .returning();
    await db.insert(schema.onshapeTokens).values({
      memberId: member.id,
      accessTokenEnc: encrypt("access"),
      refreshTokenEnc: encrypt("refresh"),
      expiresAt: new Date(Date.now() + 3600_000),
    });
    const [robot] = await db.insert(schema.robots).values({ name: "Sync bot", year: 2027 }).returning();
    const [system] = await db
      .insert(schema.systems)
      .values({
        robotId: robot.id,
        name: "Drive",
        assemblyUrl: `https://cad.onshape.com/documents/${DID}/w/${WID}/e/${EID}`,
      })
      .returning();

    const live = async () =>
      (await db.select().from(schema.parts).where(eq(schema.parts.systemId, system.id))).sort((a, b) =>
        (a.onshapeName ?? "").localeCompare(b.onshapeName ?? ""),
      );

    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    it("pulls a new system's BOM", async () => {
      bomRows = [row("A", "Plate", 2), row("B", "Bolt", 8, null), row("C", "Tube", 1)];
      const s = await updateBomFromOnshape(system.id, member.id);
      expect(s.added.sort()).toEqual(["Bolt", "Plate", "Tube"]);
      // Change check, BOM, and the parts' shapes stored at the first sync: the workspace's Part
      // Studio revisions and the Part Studio's mass properties.
      expect(s.calls).toBe(4);
      expect(s.version).toBe("#1");
      const ps = await live();
      expect(ps.map((p) => [p.onshapeName, p.quantity, p.process1, p.classification])).toEqual([
        ["Bolt", 8, null, "undefined"],
        ["Plate", 2, "cnc", "inhouse"],
        ["Tube", 1, "cnc", "inhouse"],
      ]);
    });

    it("keeps team edits and handles removed and re-keyed parts", async () => {
      const [, plate, tube] = await live();
      await applyPartChanges([plate.id], { status: "Gcoded", material: "3mm 6061-T6", note: "x" }, { memberId: member.id, via: "ui" });
      await applyPartChanges([tube.id], { status: "Gcoded" }, { memberId: member.id, via: "ui" });

      microversion = "mv2";
      // Plate qty changes; Bolt leaves CAD; Tube gets a new partId (re-keyed).
      bomRows = [row("A", "Plate", 3), row("Z", "Tube", 1)];
      const s = await updateBomFromOnshape(system.id, member.id, { force: false });
      expect(s.removed).toEqual(["Bolt"]);
      expect(s.added).toEqual([]);

      const [bolt, plate2, tube2] = await live();
      expect(bolt.removedFromCadAt).not.toBeNull();
      expect(plate2).toMatchObject({ quantity: 3, material: "3mm 6061-T6", designState: "Gcoded", note: "x" });
      expect(tube2).toMatchObject({ id: tube.id, onshapePartId: "Z", designState: "Gcoded" });
    });

    it("stops after the change check when nothing changed", async () => {
      calls.length = 0;
      const s = await updateBomFromOnshape(system.id, member.id, { force: false });
      expect(s.skipped).toBe("unchanged");
      expect(calls).toHaveLength(1);
    });

    it("brings back a part that returns to CAD", async () => {
      microversion = "mv3";
      bomRows = [row("A", "Plate", 3), row("Z", "Tube", 1), row("B", "Bolt", 8, null)];
      const s = await updateBomFromOnshape(system.id, member.id);
      expect(s.version).toBe("#3");
      expect((await live()).every((p) => p.removedFromCadAt === null)).toBe(true);
    });

    // Name collision's Dismiss (Harel, 2026-12-23).
    it("orders the rest of a bought part CAD asks more of, unless the shelf has it", async () => {
      const [item] = await db.insert(schema.inventoryItems).values({ name: `Sync bearing ${userId}`, category: "bearings", inStock: 5 }).returning();
      const bearing = async () => (await live()).find((p) => p.onshapeName === "Bearing")!;
      const others = [row("A", "Plate", 4), row("Z", "Tube", 1), row("B", "Bolt", 8, null)];
      const sync = async (qty: number) => {
        microversion = `mv-bearing-${qty}`;
        bomRows = [...others, row("BR", "Bearing", qty, null)];
        await updateBomFromOnshape(system.id, member.id);
      };
      await sync(4);
      await applyPartChanges([(await bearing()).id], { classification: "cots", inventoryItemId: item.id }, { memberId: member.id, via: "ui" });
      await applyPartChanges([(await bearing()).id], { status: "In Stock", fromStock: true }, { memberId: member.id, via: "ui" });
      await sync(5); // the shelf has one more
      expect(await bearing()).toMatchObject({ quantity: 5, designState: "In Stock", takenQty: 0 });
      await sync(10);
      const p = await bearing();
      expect(p).toMatchObject({ quantity: 10, designState: "In Order List", takenQty: 5, orderQty: null, cotsInStockAt: null });
      expect(await db.transaction((tx) => amountToOrder(tx, p))).toBe(5);
      // It arrives: the 5 go on the shelf's count, and all 10 are its.
      await applyPartChanges([p.id], { status: "In Route" }, { memberId: member.id, via: "ui" });
      await applyPartChanges([p.id], { status: "In Stock" }, { memberId: member.id, via: "ui" });
      expect(await bearing()).toMatchObject({ designState: "In Stock", takenQty: 5 });
      expect((await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, item.id)))[0].inStock).toBe(10);
      await db.delete(schema.parts).where(eq(schema.parts.id, p.id));
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, item.id));
    });

    it("orders the rest of one with no item too, and its arrival puts all of them on a shelf", async () => {
      const spring = async () => (await live()).find((p) => p.onshapeName === "Odd spring")!;
      const others = [row("A", "Plate", 4), row("Z", "Tube", 1), row("B", "Bolt", 8, null)];
      const sync = async (qty: number) => {
        microversion = `mv-spring-${qty}`;
        bomRows = [...others, row("SP", "Odd spring", qty, null)];
        await updateBomFromOnshape(system.id, member.id);
      };
      const set = async (changes: Parameters<typeof applyPartChanges>[1]) => applyPartChanges([(await spring()).id], changes, { memberId: member.id, via: "ui" });
      await sync(4);
      await set({ classification: "cots" });
      await db.update(schema.parts).set({ designState: "In Stock" }).where(eq(schema.parts.id, (await spring()).id)); // In Stock from before arrivals made items
      await sync(6);
      const p = await spring();
      expect(p).toMatchObject({ quantity: 6, designState: "In Order List", stockCount: 4, takenQty: 0, inventoryItemId: null });
      expect(await db.transaction((tx) => amountToOrder(tx, p))).toBe(2);
      await set({ status: "In Route" });
      await set({ status: "In Stock" });
      const itemId = (await spring()).inventoryItemId!;
      expect((await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, itemId)))[0].inStock).toBe(6);
      await db.delete(schema.parts).where(eq(schema.parts.id, p.id));
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, itemId));
    });

    it("keeps a dismissed part out through syncs, until Use again or its undo", async () => {
      const bolt = async () => (await live()).find((p) => p.onshapeName === "Bolt")!;
      const id = (await bolt()).id;
      expect(await dismissPart(id, true, member.id)).toBe(true);
      expect(await dismissPart(id, true, member.id)).toBe(false); // already
      expect((await bolt()).removedFromCadAt).not.toBeNull();

      microversion = "mv4";
      bomRows = [row("A", "Plate", 4), row("Z", "Tube", 1), row("B", "Bolt", 9, null)];
      const s = await updateBomFromOnshape(system.id, member.id);
      expect([s.added, s.removed]).toEqual([[], []]);
      expect(await bolt()).toMatchObject({ id, quantity: 9 }); // follows CAD, still not used
      expect((await bolt()).dismissedAt).not.toBeNull();
      expect((await bolt()).removedFromCadAt).not.toBeNull();

      expect(await dismissPart(id, false, member.id)).toBe(true);
      expect(await bolt()).toMatchObject({ dismissedAt: null, removedFromCadAt: null });

      await dismissPart(id, true, member.id);
      const [last] = await db.select().from(schema.partHistory).where(and(eq(schema.partHistory.partId, id), eq(schema.partHistory.field, "dismissedAt"))).orderBy(desc(schema.partHistory.at)).limit(1);
      const plan = await planUndo(last.batchId);
      await applyUndo(plan!.reverts, member.id, "ui", plan!.batches);
      expect(await bolt()).toMatchObject({ dismissedAt: null, removedFromCadAt: null });
    });

    it("a dismissed part that leaves CAD is just a removed one", async () => {
      const id = (await live()).find((p) => p.onshapeName === "Bolt")!.id;
      await dismissPart(id, true, member.id);
      microversion = "mv5";
      bomRows = [row("A", "Plate", 5), row("Z", "Tube", 1)];
      await updateBomFromOnshape(system.id, member.id);
      const bolt = (await live()).find((p) => p.id === id)!;
      expect(bolt.dismissedAt).toBeNull();
      expect(bolt.removedFromCadAt).not.toBeNull();
    });

    it("a BOM that would remove many parts, or all of them, waits for a member", async () => {
      const here = async () => (await live()).filter((p) => !p.removedFromCadAt).length;
      const stay = [row("A", "Plate", 5), row("Z", "Tube", 1)];
      const many = Array.from({ length: 8 }, (_, i) => row(`N${i}`, `Part ${i}`, 1));
      const sync = (rows: unknown[]) => {
        microversion += "+";
        bomRows = rows;
        return updateBomFromOnshape(system.id, member.id);
      };
      await sync([...stay, ...many]);
      expect(await here()).toBe(10);
      expect(await sync([...stay, ...many.slice(5)])).toMatchObject({ skipped: "review", removed: expect.arrayContaining(["Part 0"]) });
      expect(await here()).toBe(10);
      expect((await sync([])).skipped).toBe("review");
      expect(await here()).toBe(10);
      expect((await sync([...stay, ...many.slice(2)])).skipped).toBeUndefined(); // a couple are taken
      expect(await here()).toBe(8);
    });

    it("a bought part that leaves CAD on order keeps its order, and follows its need again when it's back", async () => {
      const [item] = await db.insert(schema.inventoryItems).values({ name: `Hub ${randomUUID()}`, inStock: 0 }).returning();
      const stay = bomRows;
      const sync = (rows: unknown[]) => {
        microversion += "+";
        bomRows = rows;
        return updateBomFromOnshape(system.id, member.id);
      };
      const hub = async () => (await live()).find((p) => p.onshapeName === "Hub")!;
      await sync([...stay, row("H", "Hub", 4, null)]);
      const { id } = await hub();
      await applyPartChanges([id], { classification: "cots", inventoryItemId: item.id, status: "In Order List" }, { memberId: member.id, via: "ui" });

      await sync(stay);
      expect(await hub()).toMatchObject({ designState: "In Order List", orderQty: 4 });
      expect((await hub()).removedFromCadAt).not.toBeNull();
      // Undoing the sync doesn't bring the part back, so its order stays too.
      const [kept] = (await db.select().from(schema.partHistory).where(and(eq(schema.partHistory.partId, id), eq(schema.partHistory.field, "orderQty")))).slice(-1);
      expect((await planUndo(kept.batchId))?.reverts.some((r) => r.partId === id && r.field === "orderQty")).not.toBe(true);

      await sync([...stay, row("H", "Hub", 6, null)]);
      expect(await hub()).toMatchObject({ id, quantity: 6, orderQty: null, removedFromCadAt: null });
      // Bought by now: what was bought stays.
      await applyPartChanges([id], { status: "In Route" }, { memberId: member.id, via: "ui" });
      await sync(stay);
      await sync([...stay, row("H", "Hub", 9, null)]);
      expect(await hub()).toMatchObject({ designState: "In Route", quantity: 9, orderQty: 6 });
      await db.delete(schema.parts).where(eq(schema.parts.id, id));
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, item.id));
    });
  });
