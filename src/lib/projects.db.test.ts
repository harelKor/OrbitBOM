// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("projects (database): set TEST_DATABASE_URL", () => {});
else
  describe("projects (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { becomeProject, syncProjectSystem } = await import("./projects");

    const systemUrl = "https://cad.onshape.com/documents/aaa/w/bbb/e/ccc";
    const robotUrl = "https://cad.onshape.com/documents/ddd/w/eee/e/fff";
    const [robot] = await db.insert(schema.robots).values({ name: `Proj ${randomUUID().slice(0, 6)}`, year: 2027, mainAssemblyUrl: robotUrl }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Only", assemblyUrl: systemUrl }).returning();

    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
    });

    const read = async () => {
      const [r] = await db.select().from(schema.robots).where(eq(schema.robots.id, robot.id));
      const [s] = await db.select().from(schema.systems).where(eq(schema.systems.id, system.id));
      return { r, s };
    };

    it("a robot made a Project takes its system's assembly, and a rename keeps it", async () => {
      await db.transaction(async (tx) => {
        await tx.update(schema.robots).set({ kind: "project" }).where(eq(schema.robots.id, robot.id));
        expect(await becomeProject(tx, robot)).toBe(system.id);
      });
      let { r, s } = await read();
      expect(r.mainAssemblyUrl).toBe(systemUrl);
      expect(s.assemblyUrl).toBe(systemUrl);

      // A rename (no assembly in the form) moves the name only.
      await db.update(schema.robots).set({ name: "Renamed" }).where(eq(schema.robots.id, robot.id));
      await syncProjectSystem(db, { ...r, name: "Renamed" }, { assembly: false });
      ({ r, s } = await read());
      expect(s).toMatchObject({ name: "Renamed", assemblyUrl: systemUrl });

      // Even a stale robot copy can't re-point the system unless the assembly was changed.
      await syncProjectSystem(db, { ...r, mainAssemblyUrl: null }, { assembly: false });
      ({ s } = await read());
      expect(s.assemblyUrl).toBe(systemUrl);

      // A new assembly from the form does move it.
      await syncProjectSystem(db, { ...r, mainAssemblyUrl: robotUrl }, { assembly: true });
      ({ s } = await read());
      expect(s.assemblyUrl).toBe(robotUrl);
    });
  });
