// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const deleted: string[] = [];
vi.mock("@/lib/storage/cleanup", async (real) => ({ ...(await real<object>()), deleteObjects: async (keys: string[]) => void deleted.push(...keys) }));
vi.mock("@/lib/storage/uploadCap", () => ({ takeUpload: async () => true, UPLOAD_CAP_REACHED: "cap" }));
vi.mock("@/lib/storage/r2", async (real) => ({ ...(await real<object>()), storageConfigured: () => true, checkUpload: async () => null, objectSize: async () => 1234, presignUpload: async (key: string) => `https://put/${key}`, objectExists: async (key: string) => key.includes("kept"), presignDownload: async (key: string) => `https://files/${key}` }));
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

    type Part = { id: string; name: string; quantity: number; made: number; shape: unknown; material: string; high: boolean; down: null };
    const taken = async () => (await call<{ parts: Part[] }>("get_print_work", { pack_id: pack.id })).parts.map(({ id, name, quantity, made, shape, material, high, down }) => ({ id, name, quantity, made, shape, material, high, down, special: "", why: "Flat side down" }));
    const send = async (parts: Awaited<ReturnType<typeof taken>>) => {
      const { file_key } = await call<{ file_key: string }>("print_build_upload_link", { pack_id: pack.id, bytes: 1234 });
      const args = { pack_id: pack.id, file_key, printer: "a1", plates: [{ material: "PLA", seconds: 3600, grams: 20, parts: parts.map((p) => ({ id: p.id, n: p.quantity })) }], parts, ai_name: "Claude" };
      const { confirm_token } = await call<{ confirm_token: string }>("save_print_build", args);
      await call("save_print_build", { ...args, confirm_token });
      return file_key;
    };
    it("saves a build on the pack, one at a time, and says when the pack moved on", async () => {
      const { robotBuilds } = await import("@/lib/print/buildStore");
      const view = async () => (await robotBuilds(robot.id)).get(pack.id)!;
      const parts = await taken();
      const first = await send(parts);
      expect(await view()).toMatchObject({ by: "Noa", ai: "Claude", printer: "A1", bytes: 1234, old: [] });
      const second = await send(parts);
      expect(deleted).toEqual([first]);
      expect(await db.select().from(schema.printBuilds).where(eq(schema.printBuilds.groupId, pack.id))).toMatchObject([{ fileKey: second }]);
      // Printing two hubs is what the build is for; asking for more of them isn't in it.
      await db.update(schema.parts).set({ doneProcess1: 3 }).where(eq(schema.parts.id, hub.id));
      expect((await view()).old).toEqual([]);
      await db.update(schema.parts).set({ quantity: 9 }).where(eq(schema.parts.id, hub.id));
      expect((await view()).old).toEqual([{ part: "Hub", text: "6 to print, the build has 3" }]);
      await expect(send(parts)).rejects.toThrow("Take it again");
    });
    it("keeps the Markforged's plates as a zip, with no printer to pick", async () => {
      const { robotBuilds } = await import("@/lib/print/buildStore");
      const [plate] = await db.insert(schema.parts).values({ ...print, process1: "3d-markforged", material: "Onyx", onshapeName: "Plate", quantity: 2 }).returning();
      const [mark] = await db.insert(schema.partGroups).values({ robotId: robot.id, name: "Onyx", machine: "3d-markforged" }).returning();
      await db.insert(schema.groupMembers).values({ groupId: mark.id, partId: plate.id, keySnapshot: {} });
      const { parts } = await call<{ parts: Part[] }>("get_print_work", { pack_id: mark.id });
      const { file_key } = await call<{ file_key: string }>("print_build_upload_link", { pack_id: mark.id, bytes: 1234 });
      expect(file_key).toMatch(/\.zip$/);
      const args = { pack_id: mark.id, file_key, printer: "mark-two", plates: [{ material: "Onyx", seconds: null, grams: null, parts: [{ id: plate.id, n: 2 }] }], parts: parts.map(({ id, name, quantity, made, shape, material, high, down }) => ({ id, name, quantity, made, shape, material, high, down, special: "4 walls", why: "Flat" })), ai_name: "Claude" };
      await expect(call("save_print_build", { ...args, file_key: file_key.replace("zip", "3mf") })).rejects.toThrow("file_key");
      await expect(call("save_print_build", { ...args, printer: "a1" })).rejects.toThrow("isn't a printer of this pack");
      const { confirm_token } = await call<{ confirm_token: string }>("save_print_build", args);
      await call("save_print_build", { ...args, confirm_token });
      expect((await robotBuilds(robot.id)).get(mark.id)).toMatchObject({ printer: "Mark Two", file: "zip", old: [] });
      expect(await db.select({ printer: schema.partGroups.printer }).from(schema.partGroups).where(eq(schema.partGroups.id, mark.id))).toEqual([{ printer: null }]);
      await db.delete(schema.partGroups).where(eq(schema.partGroups.id, mark.id));
    });
    it("takes the build's file along when the pack is deleted", async () => {
      const { fileKeysFor, fileKeysForGroup } = await import("@/lib/storage/cleanup");
      const { heldKeys } = await import("@/lib/storage/sweep");
      const keys = await fileKeysForGroup(pack.id);
      expect(keys).toHaveLength(1);
      expect(await fileKeysFor({ robotId: robot.id })).toEqual(keys);
      expect(await heldKeys([...keys, "prints/other.3mf"])).toEqual(keys);
    });
  });
