// Runs against a real Postgres when TEST_DATABASE_URL is set.
// Changing a member's name keeps their batches and the parts they're written on.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("A member's name (database): set TEST_DATABASE_URL", () => {});
else
  describe("A member's name (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const { renameMember } = await import("./memberName");

    const tag = randomUUID().slice(0, 8);
    const [noa, noaHe, dan] = [`Noa ${tag}`, `נועה ${tag}`, `Dan ${tag}`];
    const people = await db.insert(schema.members).values([noa, dan, dan].map((name) => ({ userId: randomUUID(), email: `${randomUUID()}@t.org`, name }))).returning();
    const [robot] = await db.insert(schema.robots).values({ name: `Name bot ${tag}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();
    const [part, bare] = await db
      .insert(schema.parts)
      .values([
        { systemId: system.id, onshapeName: `Plate ${tag}`, designerName: noa, fabricators: { process1: noa, process2: dan } },
        { systemId: system.id, onshapeName: `Bare ${tag}` },
      ])
      .returning();
    const [hers, his] = await db.insert(schema.partGroups).values([noa, dan].map((madeBy) => ({ robotId: robot.id, name: `Laser ${madeBy}`, machine: "laser", madeBy }))).returning();
    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(inArray(schema.members.id, people.map((p) => p.id)));
    });
    const makerOf = async (id: string) => (await db.select().from(schema.partGroups).where(eq(schema.partGroups.id, id)))[0].madeBy;
    const fabricators = async (id: string) => (await db.select().from(schema.parts).where(eq(schema.parts.id, id)))[0].fabricators;

    it("takes the batches and the parts along", async () => {
      await renameMember(people[0].id, noaHe);
      expect(await makerOf(hers.id)).toBe(noaHe);
      expect(await makerOf(his.id)).toBe(dan);
      expect(await fabricators(part.id)).toEqual({ process1: noaHe, process2: dan });
      expect(await fabricators(bare.id)).toEqual({});
      expect((await db.select().from(schema.parts).where(eq(schema.parts.id, part.id)))[0].designerName).toBe(noaHe);
    });

    it("leaves them when another member has the old name", async () => {
      await renameMember(people[1].id, `Daniel ${tag}`);
      const [now] = await db.select().from(schema.members).where(eq(schema.members.id, people[1].id));
      expect(now.name).toBe(`Daniel ${tag}`);
      expect(await makerOf(his.id)).toBe(dan);
      expect((await fabricators(part.id)).process2).toBe(dan);
    });
  });
