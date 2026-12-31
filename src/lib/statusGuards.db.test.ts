// Runs against a real Postgres when TEST_DATABASE_URL is set.
// The server's status rules: release after its checklist, QA only in its checklist, and the QA's Undo.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("status rules on the server (database): set TEST_DATABASE_URL", () => {});
else
  describe("status rules on the server (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { statusChangeDeniedFor, QA_IN_CHECKLIST, RELEASE_IN_WINDOW } = await import("./mode");
    const { setReleaseTick } = await import("./releaseChecks");
    const { RELEASE_LINE_IDS } = await import("@/config/checklists");
    const { loadPartQa, submitQa } = await import("./qa/qa");
    const { answerFor } = await import("./qa/checklist");
    const { undoBatch } = await import("./actions/revert");
    const { computeStatus } = await import("./status");

    const tag = randomUUID().slice(0, 6);
    const [member] = await db.insert(schema.members).values({ userId: randomUUID(), email: `guard-${tag}@t.org`, name: "Lead" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: `Guard bot ${tag}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "300" }).returning();
    const made = { systemId: system.id, classification: "inhouse" as const, material: "3mm 6061-T6", process1: "laser", quantity: 2 };

    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    const row = async (id: string) => (await db.select().from(schema.parts).where(eq(schema.parts.id, id)))[0];

    it("Released waits for the release checklist where the app asks for it, and never comes through MCP", async () => {
      const [plate] = await db.insert(schema.parts).values({ ...made, onshapeName: "Plate" }).returning();
      const [going] = await db.insert(schema.parts).values({ ...made, onshapeName: "Going", designState: "In Process 1" }).returning();
      const release = { status: "Released" };
      expect(await statusChangeDeniedFor("cad", [plate.id], release, { via: "mcp" })).toBe(RELEASE_IN_WINDOW);
      expect(await statusChangeDeniedFor("edit", [plate.id], release, { via: "mcp" })).toBe(RELEASE_IN_WINDOW);
      // Back to Released from the shop isn't a release.
      expect(await statusChangeDeniedFor("build", [going.id], release, { via: "mcp" })).toBeNull();
      // The CAD Team's status menu and the Release bar ask for the system's lines.
      expect(await statusChangeDeniedFor("cad", [plate.id], release, { release: "menu" })).toMatch(/release checklist/);
      expect(await statusChangeDeniedFor("build", [plate.id], release, { release: "bar" })).toMatch(/release checklist/);
      // Edit's own status menu confirms without the checklist, and other paths are as they were.
      expect(await statusChangeDeniedFor("edit", [plate.id], release, { release: "menu" })).toBeNull();
      expect(await statusChangeDeniedFor("cad", [plate.id], release)).toBeNull();
      for (const line of RELEASE_LINE_IDS) await setReleaseTick(system.id, line, true, member.id);
      expect(await statusChangeDeniedFor("cad", [plate.id], release, { release: "menu" })).toBeNull();
      expect(await statusChangeDeniedFor("build", [plate.id], release, { release: "bar" })).toBeNull();
    });

    it("a prototype's release asks its own two lines, no others", async () => {
      const [season] = await db.insert(schema.robots).values({ name: `Prototypes ${randomUUID().slice(0, 6)}`, year: 2027, kind: "prototypes" }).returning();
      try {
        const [claw] = await db.insert(schema.systems).values({ robotId: season.id, name: "Claw" }).returning();
        const [p] = await db.insert(schema.parts).values({ ...made, systemId: claw.id, onshapeName: "Finger" }).returning();
        const ask = () => statusChangeDeniedFor("cad", [p.id], { status: "Released" }, { release: "menu" });
        await setReleaseTick(claw.id, "proto_material", true, member.id);
        expect(await ask()).toMatch(/release checklist/);
        await setReleaseTick(claw.id, "proto_bought", true, member.id);
        expect(await ask()).toBeNull();
      } finally {
        await db.delete(schema.robots).where(eq(schema.robots.id, season.id));
      }
    });

    it("a QA on the way is passed only by its checklist; an admin in Edit may still skip it", async () => {
      const [bent] = await db
        .insert(schema.parts)
        .values({ ...made, onshapeName: "Bent", doneProcess1: 2, addedProcesses: [{ machine: "bending", done: 0, qa: true, qaDone: false }] })
        .returning();
      expect(computeStatus(bent)).toBe("Ready for QA");
      for (const mode of ["build", "cad"] as const) {
        expect(await statusChangeDeniedFor(mode, [bent.id], { status: "Released P2" })).toBe(QA_IN_CHECKLIST);
        expect(await statusChangeDeniedFor(mode, [bent.id], { addedProcesses: [{ machine: "bending", qa: false }] })).toBe(QA_IN_CHECKLIST);
      }
      expect(await statusChangeDeniedFor("edit", [bent.id], { status: "Released P2" })).toBeNull();
      // Shop Fab's own move keeps it at the laser.
      expect(await statusChangeDeniedFor("build", [bent.id], { status: "Released", atProcess: true })).toBeNull();
    });

    it("In Stock on a shop-made part comes from its QA for the CAD Team too", async () => {
      const [plate] = await db.insert(schema.parts).values({ ...made, onshapeName: "Done plate", doneProcess1: 2 }).returning();
      expect(await statusChangeDeniedFor("cad", [plate.id], { status: "In Stock" })).toMatch(/QA checklist/);
      expect(await statusChangeDeniedFor("build", [plate.id], { status: "In Stock" })).not.toBeNull();
      expect(await statusChangeDeniedFor("edit", [plate.id], { status: "In Stock" })).toBeNull();
    });

    it("Undo of a QA approval puts the part back as the QA found it, every process made", async () => {
      const [part] = await db
        .insert(schema.parts)
        .values({ ...made, onshapeName: "Laser CNC", doneProcess1: 2, addedProcesses: [{ machine: "cnc", done: 2, qa: false, qaDone: false }] })
        .returning();
      expect(computeStatus(part)).toBe("Ready for QA");
      const answers = Object.fromEntries((await loadPartQa(part.id))!.lines.map((l) => [l.key, answerFor(l, true)]));
      const done = await submitQa(part.id, answers, "approved", null, member.id);
      if (!("batchId" in done)) throw new Error(done.error);
      expect(computeStatus(await row(part.id))).toBe("In Stock");
      expect((await undoBatch(done.batchId, member.id)).batchId).toBeTruthy();
      const back = await row(part.id);
      expect(computeStatus(back)).toBe("Ready for QA");
      expect(back.doneProcess1).toBe(2);
      expect(back.addedProcesses[0]).toMatchObject({ machine: "cnc", done: 2 });
    });
  });
