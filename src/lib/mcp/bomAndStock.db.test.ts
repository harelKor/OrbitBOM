// Runs against a real Postgres when TEST_DATABASE_URL is set. Onshape is replaced by a fake fetch.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;
const DID = "4123456789abcdef01234567";
const CAD = "5123456789abcdef01234567";

// What a member's Claude shows before confirming is what gets applied.
if (!url) describe.skip("MCP BOM update and stock (database): set TEST_DATABASE_URL", () => {});
else
  describe("MCP BOM update and stock (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.MCP_SECRET = "test-secret";
    process.env.ONSHAPE_TOKEN_KEY = randomBytes(32).toString("base64");
    const { db, schema } = await import("@/db");
    const { eq, sql } = await import("drizzle-orm");
    const { encrypt } = await import("@/lib/crypto");
    const { callTool } = await import("./tools");

    let bom: Record<string, [string, number]> = { A: ["Plate", 2], B: ["Spacer", 4] };
    let sent = 0;
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      sent++;
      const path = input.split("?")[0];
      let body: unknown;
      if ((init?.method ?? "GET") === "POST") body = { id: "rel", name: "V1", createdAt: new Date().toISOString() };
      else if (path.endsWith("/versions")) body = [];
      else if (input.includes("/elements")) body = [{ id: "studio", microversionId: "e1" }];
      else if (input.includes("currentmicroversion")) body = { microversion: `mv${JSON.stringify(bom)}` };
      else if (input.includes("/massproperties"))
        body = { bodies: Object.fromEntries([...input.matchAll(/partId=(\w+)/g)].map((m) => [m[1], { volume: [1], periphery: [6], principalInertia: [1, 2, 3], hasMass: true }])) };
      else if (input.includes("/versions/")) body = { name: "V1", microversion: "cadmv" };
      else if (/\/documents\/\w+$/.test(path)) body = { defaultWorkspace: { id: "cadw" } };
      else if (input.includes("/bom"))
        body = {
          headers: [{ id: "n", name: "Name" }, { id: "q", name: "Quantity" }],
          rows: Object.entries(bom).map(([partId, [n, q]]) => ({ itemSource: { documentId: CAD, elementId: "studio", partId, wvmType: "v", wvmId: "v1" }, headerIdToValue: { n, q } })),
        };
      else return new Response("no", { status: 500 });
      return new Response(JSON.stringify(body));
    });
    await db.delete(schema.onshapeCache).where(sql`key like ${`%${DID}%`} or key like ${`%${CAD}%`}`);

    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Claude's member", isAdmin: true, onshapeConnected: true }).returning();
    await db.insert(schema.onshapeTokens).values({ memberId: member.id, accessTokenEnc: encrypt("a"), refreshTokenEnc: encrypt("r"), expiresAt: new Date(Date.now() + 3600_000) });
    const [robot] = await db.insert(schema.robots).values({ name: "MCP bot", year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Arm", assemblyUrl: `https://cad.onshape.com/documents/${DID}/w/${DID}/e/${DID}` }).returning();
    // A counted category of its own: a fresh database's first one is a sheet one, and nothing holds units of a sheet.
    const [category] = await db.insert(schema.inventoryCategories).values({ id: `counted-${userId}`, label: "Counted things" }).returning();
    const [item] = await db.insert(schema.inventoryItems).values({ name: `Bearing ${userId}`, inStock: 10, category: category.id }).returning();

    afterAll(async () => {
      await db.delete(schema.aiLogs).where(eq(schema.aiLogs.memberId, member.id));
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, item.id));
      await db.delete(schema.inventoryCategories).where(eq(schema.inventoryCategories.id, category.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });
    type Preview = { confirm_token: string | null; count: number; preview: { changes?: { change: string; part: string }[] } };
    const names = async () => (await db.select().from(schema.parts).where(eq(schema.parts.systemId, system.id))).map((p) => `${p.onshapeName} ${p.quantity}`).sort();

    it("shows the BOM's changes first and commits exactly those", async () => {
      const args = { system_id: system.id, ai_name: "Test" };
      const first = (await callTool("update_bom_from_onshape", args, { member })) as Preview;
      expect(first.preview.changes).toMatchObject([{ change: "added", part: "Plate", quantity: 2 }, { change: "added", part: "Spacer", quantity: 4 }]);
      expect(await names()).toEqual([]);

      // Onshape changed and someone looked again: the first list isn't what's waiting any more.
      bom = { A: ["Plate", 3], B: ["Spacer", 4] };
      const second = (await callTool("update_bom_from_onshape", args, { member })) as Preview;
      await expect(callTool("update_bom_from_onshape", { ...args, confirm_token: first.confirm_token }, { member })).rejects.toThrow("has changed since");
      expect(await names()).toEqual([]);

      // Changed once more, unseen: what was shown is what is committed.
      bom = { A: ["Plate", 9] };
      await callTool("update_bom_from_onshape", { ...args, confirm_token: second.confirm_token }, { member });
      expect(await names()).toEqual(["Plate 3", "Spacer 4"]);
      expect(sent).toBeGreaterThan(0);
    });

    it("previews a stock change again when the stock moved in between", async () => {
      const args = { item_id: item.id, delta: -2, ai_name: "Test" };
      const p = (await callTool("adjust_stock", args, { member })) as Preview;
      await db.update(schema.inventoryItems).set({ inStock: 6 }).where(eq(schema.inventoryItems.id, item.id));
      await expect(callTool("adjust_stock", { ...args, confirm_token: p.confirm_token }, { member })).rejects.toThrow("has changed since");
      const again = (await callTool("adjust_stock", args, { member })) as Preview;
      await callTool("adjust_stock", { ...args, confirm_token: again.confirm_token }, { member });
      const [row] = await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, item.id));
      expect(row.inStock).toBe(4);
    });

    // A stocktake through Claude is what's in the drawer, as in the app (Harel, 2026-12-31).
    it("counts a drawer and says what it assumed of the systems' units", async () => {
      await db.insert(schema.parts).values({ systemId: system.id, displayName: "Bearing", classification: "cots", inventoryItemId: item.id, quantity: 4, designState: "In Stock" });
      const ask = async (args: Record<string, unknown>) => (await callTool("adjust_stock", { item_id: item.id, ai_name: "Test", ...args }, { member })) as Preview & { preview: Record<string, unknown> };
      expect((await ask({ counted: 5 })).preview).toMatchObject({ in_stock: { from: 4, to: 5 }, with_systems: [{ units: 4, assumed: "among the counted ones" }] });
      const p = await ask({ counted: 5, held_units: "not_in_drawer" });
      expect(p.preview).toMatchObject({ in_stock: { from: 4, to: 9 }, with_systems: [{ units: 4, assumed: "not in the drawer, added" }] });
      await ask({ counted: 5, held_units: "not_in_drawer", confirm_token: p.confirm_token });
      expect((await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, item.id)))[0].inStock).toBe(9);
      await expect(ask({ counted: 5, delta: 1 })).rejects.toThrow("one of them");
      await expect(ask({})).rejects.toThrow("one of them");
    });
  });
