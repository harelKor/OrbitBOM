// Whose Onshape account an action runs on. Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Shared Onshape account (database): set TEST_DATABASE_URL", () => {});
else
  describe("Shared Onshape account (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.ONSHAPE_TOKEN_KEY = randomBytes(32).toString("base64");
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const { onshapeAccount } = await import("./account");
    const { members } = schema;
    const add = async (name: string, more: Partial<typeof members.$inferInsert>) => {
      const userId = randomUUID();
      const [m] = await db.insert(members).values({ userId, email: `${userId}@t.org`, name, ...more }).returning();
      return m;
    };
    const lead = await add("Lead", { isAdmin: true, onshapeConnected: true });
    const cad = await add("Cad", { onshapeConnected: true, team: "cad" });
    const build = await add("Build", { team: "build" });
    afterAll(async () => {
      await db.delete(members).where(inArray(members.id, [lead.id, cad.id, build.id]));
    });
    const set = (id: string, v: Partial<typeof members.$inferInsert>) => db.update(members).set(v).where(eq(members.id, id));

    it("lends an admin's account only when they said so, to members with none who can work", async () => {
      expect(await onshapeAccount(build, "build")).toMatchObject({ id: build.id, onshapeConnected: false });
      await set(lead.id, { sharesOnshape: true });
      expect(await onshapeAccount(build, "build")).toEqual({ id: lead.id, onshapeConnected: true });
      expect(await onshapeAccount(build, "build", { get: true })).toEqual({ id: lead.id, onshapeConnected: true });
      expect(await onshapeAccount(cad, "cad")).toMatchObject({ id: cad.id, onshapeConnected: true });
      expect(await onshapeAccount(lead, "edit")).toMatchObject({ id: lead.id, onshapeConnected: true });
      // Read only: what's stored, never the shared account.
      expect(await onshapeAccount(build, "none")).toEqual({ id: build.id, onshapeConnected: false });
      expect(await onshapeAccount(cad, "none", { get: true })).toEqual({ id: cad.id, onshapeConnected: false });
    });

    it("stops when they disconnect, aren't an admin any more, or stop sharing", async () => {
      for (const [off, on] of [[{ onshapeConnected: false }, { onshapeConnected: true }], [{ isAdmin: false }, { isAdmin: true }], [{ sharesOnshape: false }, {}]] as const) {
        await set(lead.id, off);
        expect(await onshapeAccount(build, "build")).toMatchObject({ id: build.id, onshapeConnected: false });
        if (Object.keys(on).length) await set(lead.id, on);
      }
    });
  });
