// Runs against a real Postgres when TEST_DATABASE_URL is set.
// The Naming panel's Apply: a name someone else changed while the panel was open stays theirs.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
const who = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/mode", async (real) => ({ ...(await real<typeof import("@/lib/mode")>()), checkCapability: async () => ({ member: who }) }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("naming Apply (database): set TEST_DATABASE_URL", () => {});
else
  describe("naming Apply (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { applyNaming } = await import("@/app/(app)/naming-actions");
    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Namer" }).returning();
    who.id = member.id;
    const [robot] = await db.insert(schema.robots).values({ name: `Name bot ${randomUUID().slice(0, 6)}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "300 Intake" }).returning();
    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    it("keeps a colleague's name and lists it, until it's applied over knowingly", async () => {
      const [a, b] = await db.insert(schema.parts).values(["plate", "shaft"].map((n) => ({ systemId: system.id, onshapePartId: n, onshapeName: n, classification: "inhouse" as const, quantity: 1 }))).returning();
      const nameOf = async (id: string) => (await db.select().from(schema.parts).where(eq(schema.parts.id, id)))[0].displayName;
      const apply = (from: [string, string], to: [string, string]) => applyNaming({ systemId: system.id, names: [{ id: a.id, name: to[0], from: from[0] }, { id: b.id, name: to[1], from: from[1] }] });
      expect((await apply(["plate", "shaft"], ["P1", "S1"])).others).toBeUndefined();
      await db.update(schema.parts).set({ displayName: "S1 hex" }).where(eq(schema.parts.id, b.id));
      const second = await apply(["P1", "S1"], ["P2", "S2"]);
      expect(second).toMatchObject({ message: "Named 1 part.", others: [{ id: b.id, now: "S1 hex" }] });
      expect([await nameOf(a.id), await nameOf(b.id)]).toEqual(["P2", "S1 hex"]);
      expect((await apply(["P2", "S1 hex"], ["P2", "S2"])).others).toBeUndefined();
      expect(await nameOf(b.id)).toBe("S2");
    });
  });
