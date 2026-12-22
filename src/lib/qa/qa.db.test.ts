// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("QA checklists (database): set TEST_DATABASE_URL", () => {});
else
  describe("QA checklists (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const { lastQaFails, loadPartQa, submitQa } = await import("./qa");
    const { computeStatus } = await import("@/lib/status");

    const tag = randomUUID().slice(0, 6);
    const [member] = await db.insert(schema.members).values({ userId: randomUUID(), email: `qa-${tag}@t.org`, name: "Checker" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: `QA bot ${tag}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Arm" }).returning();
    const ready = { systemId: system.id, classification: "inhouse" as const, process1: "laser", quantity: 2, doneProcess1: 2 };
    const [plate, other] = await db.insert(schema.parts).values([{ ...ready, onshapeName: "Plate" }, { ...ready, onshapeName: "Other" }]).returning();
    const lines = await db
      .insert(schema.qaChecklistItems)
      .values([
        { text: `Deburred ${tag}`, rule: { type: "made" as const, machines: ["laser"] }, position: 1000 },
        { text: `Right part ${tag}`, rule: { type: "cots" as const }, position: 1001 },
      ])
      .returning();
    const [own] = await db.insert(schema.partQaItems).values({ partId: plate.id, text: "Hole spacing", measure: true }).returning();

    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.qaChecklistItems).where(inArray(schema.qaChecklistItems.id, lines.map((l) => l.id)));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    const status = async (id: string) => computeStatus((await db.select().from(schema.parts).where(eq(schema.parts.id, id)))[0]);
    // Other tests' team lines may be in the list too: answer every line the part has.
    const allPass = async (id: string, value = "40.1") => Object.fromEntries((await loadPartQa(id))!.lines.map((l) => [l.key, { pass: true, value }]));

    it("lists the team's lines its rules pick and the part's own", async () => {
      const qa = await loadPartQa(plate.id);
      expect(qa?.waiting).toBe(true);
      expect(qa?.stage).toBe("final");
      const keys = qa!.lines.map((l) => l.key);
      expect(keys).toContain(`t:${lines[0].id}`);
      expect(keys).not.toContain(`t:${lines[1].id}`);
      expect(keys).toContain(`p:${own.id}`);
    });

    it("approves only when every line passed, then moves the part on", async () => {
      expect(await submitQa(plate.id, { [`t:${lines[0].id}`]: { pass: true } }, "approved", null, member.id)).toMatchObject({ error: expect.any(String) });
      expect(await status(plate.id)).toBe("Ready for QA");
      const answers = await allPass(plate.id);
      expect(await submitQa(plate.id, answers, "approved", null, member.id)).toHaveProperty("batchId");
      expect(await status(plate.id)).toBe("In Stock");
      const [check] = await db.select().from(schema.qaChecks).where(eq(schema.qaChecks.partId, plate.id));
      expect(check).toMatchObject({ outcome: "approved", stage: "final", memberId: member.id });
      expect(check.items.find((i) => i.key === `p:${own.id}`)).toMatchObject({ pass: true, value: "40.1", measure: true });
      expect(await submitQa(plate.id, answers, "approved", null, member.id)).toEqual({ error: "This part isn't waiting for QA any more." });
    });

    it("a failed QA needs a reason and sends the part where the checker says", async () => {
      expect(await submitQa(other.id, {}, "Secondary Production", " ", member.id)).toMatchObject({ error: expect.any(String) });
      expect(await submitQa(other.id, { [`t:${lines[0].id}`]: { pass: false } }, "Secondary Production", "Burrs on the edge", member.id)).toHaveProperty("batchId");
      expect(await status(other.id)).toBe("Secondary Production");
      const qa = await loadPartQa(other.id);
      expect(qa?.waiting).toBe(false);
      expect(qa?.last[0]).toMatchObject({ outcome: "Secondary Production", by: "Checker", note: "Burrs on the edge" });
      // The migrations' starter lines are on the list too, unanswered, so failed as well.
      expect(qa?.last[0].failed).toContain(`Deburred ${tag}`);
    });

    it("gives Shop Fab each part's newest failed QA, not an approved one", async () => {
      const fails = await lastQaFails([other.id, plate.id]);
      expect([...fails.keys()]).toEqual([other.id]);
      expect(fails.get(other.id)).toMatchObject({ by: "Checker", note: "Burrs on the edge" });
      expect(fails.get(other.id)!.failed.map((f) => f.text)).toContain(`Deburred ${tag}`);
      expect(await lastQaFails([])).toEqual(new Map());
    });
  });
