// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

// What the tools answer a member's Claude: nothing silently empty, nothing made by a typo.
if (!url) describe.skip("MCP answers (database): set TEST_DATABASE_URL", () => {});
else
  describe("MCP answers (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.MCP_SECRET = "test-secret";
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const { callTool } = await import("./tools");
    const { inIds } = await import("@/db/ids");

    const tag = randomUUID().slice(0, 8);
    const [member] = await db.insert(schema.members).values({ userId: randomUUID(), email: `${tag}@t.org`, name: "Asker", isAdmin: true }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: `Bot ${tag}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Arm" }).returning();
    const [a, b, gone] = await db
      .insert(schema.parts)
      .values([
        { systemId: system.id, displayName: "Plate A", quantity: 1, classification: "inhouse" as const, process1: "cnc", doneProcess1: 1 },
        { systemId: system.id, displayName: "Plate B", quantity: 1, classification: "inhouse" as const, process1: "cnc" },
        { systemId: system.id, displayName: "Plate C", quantity: 1, classification: "inhouse" as const, removedFromCadAt: new Date() },
      ])
      .returning();
    const [zone] = await db.insert(schema.inventoryLocations).values({ name: `Shelves ${tag}` }).returning();
    const [drawer] = await db.insert(schema.inventoryLocations).values({ name: `Drawer ${tag}`, parentId: zone.id, kind: "drawer" as const }).returning();
    const [door] = await db.insert(schema.inventoryLocations).values({ name: `Door ${tag}`, parentId: zone.id, kind: "zone" as const, linkId: zone.id }).returning();
    const [item] = await db.insert(schema.inventoryItems).values({ name: `Hex bearing ${tag} 1/2in`, inStock: 3, locationId: drawer.id }).returning();

    afterAll(async () => {
      await db.delete(schema.aiLogs).where(eq(schema.aiLogs.memberId, member.id));
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.inventoryItems).where(inArray(schema.inventoryItems.locationId, [zone.id, drawer.id]));
      await db.delete(schema.inventoryLocations).where(inArray(schema.inventoryLocations.id, [door.id, drawer.id, zone.id]));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });
    const read = <T,>(name: string, args: object) => callTool(name, args, { member }) as Promise<T>;
    const write = async (name: string, args: object) => {
      const all = { ...args, ai_name: "Test" };
      const p = (await callTool(name, all, { member })) as { confirm_token: string };
      return callTool(name, { ...all, confirm_token: p.confirm_token }, { member });
    };
    const places = async () => (await db.select({ id: schema.inventoryLocations.id }).from(schema.inventoryLocations)).length;

    it("find_parts takes the status as the site shows it and refuses an unknown one", async () => {
      type Found = { total: number; parts: { id: string }[] };
      for (const status of ["Ready QA", "ready for qa"]) expect((await read<Found>("find_parts", { system_id: system.id, status })).parts.map((p) => p.id)).toEqual([a.id]);
      await expect(read("find_parts", { system_id: system.id, status: "Done" })).rejects.toThrow(/Unknown status "Done".*Ready for QA/);
    });

    it("search_inventory reads words in any order and says where the item is", async () => {
      const { items } = await read<{ items: { id: string; where: string | null }[] }>("search_inventory", { text: `${tag} bearing` });
      expect(items).toMatchObject([{ id: item.id, where: `Shelves ${tag}, Drawer ${tag}` }]);
    });

    it("group_parts leaves batches alone, refuses parts off the BOM and makes a whole group", async () => {
      const [batch] = await db.insert(schema.partGroups).values({ robotId: robot.id, name: "CNC batch", machine: "cnc" }).returning();
      await expect(write("group_parts", { part_ids: [a.id], group_id: batch.id })).rejects.toThrow(/Shop Fab batch/);
      await expect(write("group_parts", { part_ids: [a.id, gone.id], name: "G" })).rejects.toThrow(/1 of these parts isn't on the BOM/);
      const { group_id } = (await write("group_parts", { part_ids: [a.id, b.id], name: "G" })) as { group_id: string };
      const inIt = await db.select().from(schema.groupMembers).where(eq(schema.groupMembers.groupId, group_id));
      expect(inIt.map((m) => m.partId).sort()).toEqual([a.id, b.id].sort());
    });

    it("add_inventory_items puts items in places that exist and makes none", async () => {
      const before = await places();
      await expect(write("add_inventory_items", { items: [{ name: `New ${tag}`, location: `Shelvs ${tag}` }] })).rejects.toThrow(new RegExp(`No place "Shelvs ${tag}".*Shelves ${tag}`));
      await expect(write("add_inventory_items", { items: [{ name: `New ${tag}`, location: `Door ${tag}` }] })).rejects.toThrow(/door to another zone/);
      const { item_ids } = (await write("add_inventory_items", { items: [{ name: `New ${tag}`, location: `shelves ${tag}` }] })) as { item_ids: string[] };
      const [made] = await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, item_ids[0]));
      expect(made.locationId).toBe(zone.id);
      expect(await places()).toBe(before);
    });

    it("set_inventory_info moves an item only to a place that exists", async () => {
      const before = await places();
      await expect(write("set_inventory_info", { items: [{ item_id: item.id, location: "Nowhere at all" }] })).rejects.toThrow(/No place "Nowhere at all"/);
      await write("set_inventory_info", { items: [{ item_id: item.id, location: `Shelves ${tag}` }] });
      const [now] = await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, item.id));
      expect(now.locationId).toBe(zone.id);
      expect(await places()).toBe(before);
    });

    it("a link is a web link", async () => {
      await expect(read("add_inventory_item", { name: "x", product_url: "javascript:alert(1)", ai_name: "Test" })).rejects.toThrow();
    });

    it("inIds finds what inArray does, and nothing for no ids", async () => {
      const find = async (ids: string[]) => (await db.select({ id: schema.parts.id }).from(schema.parts).where(inIds(schema.parts.id, ids))).map((r) => r.id).sort();
      expect(await find([a.id, b.id, a.id, randomUUID()])).toEqual([a.id, b.id].sort());
      expect(await find([])).toEqual([]);
    });
  });
