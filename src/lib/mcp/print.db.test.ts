// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/storage/r2", async (real) => ({ ...(await real<object>()), storageConfigured: () => true, objectExists: async (key: string) => key.includes("kept"), presignDownload: async (key: string) => `https://files/${key}` }));
const url = process.env.TEST_DATABASE_URL;

// A 3D Printing pack handed to Claude (plan/print-builds.md, Harel 2027-01-01).
if (!url) describe.skip("print packs for Claude (database): set TEST_DATABASE_URL", () => {});
else
  describe("print packs for Claude (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.MCP_SECRET = "test-secret";
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { callTool } = await import("./tools");

    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Noa", team: "build" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: "Print bot", year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();
    const print = { systemId: system.id, process1: "3d-bambu", status: "Released", material: "PLA" } as const;
    const [hub, cap, done] = await db
      .insert(schema.parts)
      .values([
        { ...print, onshapeName: "Hub", quantity: 4, doneProcess1: 1, note: "takes the belt" },
        { ...print, onshapeName: "Cap", quantity: 1 },
        { ...print, onshapeName: "Done", quantity: 2, doneProcess1: 2 },
      ])
      .returning();
    const [pack, shop] = await db.insert(schema.partGroups).values([{ robotId: robot.id, name: "Pulleys", machine: "3d-bambu", printer: "a1" }, { robotId: robot.id, name: "Plates", machine: "cnc" }]).returning();
    await db.insert(schema.groupMembers).values([hub, cap, done].map((p) => ({ groupId: pack.id, partId: p.id, keySnapshot: {} })));
    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });
    const call = <T>(tool: string, args: object) => callTool(tool, args, { member } as never) as Promise<T>;

    it("lists the packs with something left to make", async () => {
      const { packs } = await call<{ packs: { id: string }[] }>("get_print_work", {});
      expect(packs.find((p) => p.id === pack.id)).toMatchObject({ name: "Pulleys", printer: "a1", parts: 2, pieces: 4 });
      expect(packs.some((p) => p.id === shop.id)).toBe(false);
    });
    it("gives a pack's parts, and only what's still to make", async () => {
      const got = await call<{ parts: { name: string }[] }>("get_print_work", { pack_id: pack.id });
      expect(got.parts.map((p) => p.name).sort()).toEqual(["Cap", "Hub"]);
      expect(got.parts.find((p) => p.name === "Hub")).toMatchObject({ quantity: 3, system: "Intake", note: "takes the belt" });
    });
    it("says why a part has no file, and refuses a batch of another machine", async () => {
      const { files } = await call<{ files: { why_not?: string }[] }>("get_print_files", { pack_id: pack.id });
      expect(files).toHaveLength(2);
      expect(files[0].why_not).toContain("isn't from Onshape");
      await expect(call("get_print_work", { pack_id: shop.id })).rejects.toThrow("isn't a 3D Printing pack");
    });
  });
