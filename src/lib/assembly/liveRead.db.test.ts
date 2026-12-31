// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/storage/r2", async (original) => ({ ...(await original<object>()), imageUrl: async (key: string) => `https://r2.test/${key}` }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("A tick's rows (database): set TEST_DATABASE_URL", () => {});
else
  describe("A tick's rows (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { liveAfterTick, liveAll, liveWorking, stepTicks } = await import("./liveRead");
    const { withLive } = await import("./live");
    const { ticksWord } = await import("./doing");
    const { setWorking, whoIsOn } = await import("./workingSave");
    const { loadAssembly } = await import("@/lib/data/assembly");

    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Noa Cohen", team: "build" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: "Live bot", year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();
    const [plate, tube] = await db
      .insert(schema.parts)
      .values([
        { systemId: system.id, sourceDid: "d", sourceEid: "e", onshapePartId: "P1", onshapeName: "Plate", quantity: 2 },
        { systemId: system.id, sourceDid: "d", sourceEid: "e", onshapePartId: "P2", onshapeName: "Tube", quantity: 3 },
      ])
      .returning();
    const [a, b, draft] = await db
      .insert(schema.assemblySteps)
      .values([
        { systemId: system.id, position: 0, title: "A", partKeys: ["d:e:P1"] },
        { systemId: system.id, position: 1, title: "B", partKeys: ["d:e:P2"] },
        { systemId: system.id, position: 2, title: "Draft", draft: true },
      ])
      .returning();
    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });
    const word = async () => ticksWord((await stepTicks(robot.id)).map((r) => ({ at: r.tick?.at ?? null, updatedAt: r.updatedAt })), [...(await whoIsOn(robot.id))].map(([step, w]) => ({ step, member: w.id })));
    const pageWord = (d: Awaited<ReturnType<typeof loadAssembly>>) =>
      ticksWord(
        d.steps.filter((s) => !s.draft).map((s) => ({ at: s.tick?.at ?? null, updatedAt: s.updatedAt ?? "" })),
        d.steps.flatMap((s) => (s.working ? [{ step: s.id, member: s.working.id }] : [])),
      );

    it("answers a tick with the step's tick, who is on what and the parts' counts", async () => {
      await db.insert(schema.assemblyTicks).values({ stepId: a.id, memberId: member.id });
      await db.update(schema.parts).set({ inRobot: 2 }).where(eq(schema.parts.id, plate.id));
      const live = await liveAfterTick(robot.id, a.id, [plate.id, tube.id]);
      expect(Object.keys(live.ticks!)).toEqual([a.id]);
      expect(live.ticks![a.id]).toMatchObject({ by: "Noa Cohen" });
      expect(live.working).toEqual({});
      expect(live.inRobot).toEqual({ [plate.id]: 2, [tube.id]: 0 });
      expect(await liveAfterTick(robot.id, draft.id, [])).toMatchObject({ ticks: {}, inRobot: {} }); // drafts never
    });

    it("a page with the rows put in has the server's word, so it asks no more", async () => {
      const before = await loadAssembly(robot.id, { working: true });
      await setWorking(robot.id, member.id, b.id, true);
      await db.insert(schema.assemblyTicks).values({ stepId: b.id, memberId: member.id }).onConflictDoNothing();
      expect(pageWord(before)).not.toBe(await word());
      const rows = await stepTicks(robot.id);
      expect(rows.map((r) => r.id).sort()).toEqual([a.id, b.id].sort());
      const live = await liveAll(robot.id, rows, (await liveWorking(robot.id)).working);
      expect(live).toMatchObject({ allParts: true, inRobot: { [plate.id]: 2 }, working: { [b.id]: { id: member.id, by: "Noa" } } });
      expect(pageWord(withLive(before, live))).toBe(await word());
      expect(pageWord(await loadAssembly(robot.id, { working: true }))).toBe(await word());
    });
  });
