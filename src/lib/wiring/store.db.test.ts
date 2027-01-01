// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { smallWiring } from "./fixture";
import { allKeys, cableKey } from "./ticks";

vi.mock("server-only", () => ({}));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("wiring (database): set TEST_DATABASE_URL", () => {});
else
  describe("wiring (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const store = await import("./store");
    const { loadWiring, robotsWired, weighedCad, wiringWeight } = await import("@/lib/data/wiring");
    const { loadRobotNumbers } = await import("@/lib/data/integration");
    const { loadCheckData, setPartWeight } = await import("@/lib/check/store");
    const { weightKey } = await import("./weight");

    const tag = randomUUID().slice(0, 6);
    const [dana] = await db.insert(schema.members).values({ userId: randomUUID(), email: `dana-${tag}@example.com`, name: "Dana" }).returning();
    const [robot, other] = await db.insert(schema.robots).values([{ name: `Wired ${tag}`, year: 2027 }, { name: `Bare ${tag}`, year: 2027 }]).returning();
    const pdp = weightKey(`PDP ${tag}`);

    const send = (change: (w: ReturnType<typeof smallWiring>) => void = () => {}) => {
      const w = smallWiring();
      w.data.weight[1].name = `PDP ${tag}`; // typed weights are for every robot: not to meet another test's
      change(w);
      return store.keepWiring({ robotId: robot.id, ...w, modelKey: store.newModelKey(robot.id), modelBytes: 10, note: null, aiName: "Claude", memberId: dana.id });
    };

    afterAll(async () => {
      await db.delete(schema.robots).where(inArray(schema.robots.id, [robot.id, other.id]));
      await db.delete(schema.partWeights).where(eq(schema.partWeights.key, pdp));
      await db.delete(schema.members).where(eq(schema.members.id, dana.id));
    });

    it("is for admins until one shows it, and counts in the robot's weight from then", async () => {
      await db.insert(schema.designChecks).values({ robotId: robot.id, model: "final", sig: "x", ranBy: dana.id, results: { weight: { totalG: 40_000, bySystem: [], parts: [] } } as never });
      const first = await send();
      expect(first.seq).toBe(1);
      expect(await loadWiring(robot.id)).toBeNull();
      expect((await loadWiring(robot.id, { admin: true }))?.version).toMatchObject({ seq: 1, shown: false, aiName: "Claude", by: "Dana" });
      expect((await robotsWired()).get(robot.id)).toEqual({ shown: false });
      expect(await wiringWeight(robot.id)).toBeNull();
      expect(await loadRobotNumbers(robot.id)).toMatchObject({ totalKg: 40, wiringKg: null });

      await store.showWiring(robot.id, first.id);
      expect((await robotsWired()).get(robot.id)).toEqual({ shown: true });
      expect((await robotsWired()).has(other.id)).toBe(false);
      expect((await loadWiring(robot.id))?.version.seq).toBe(1);
      expect(await loadRobotNumbers(robot.id)).toMatchObject({ totalKg: 40.68, wiringKg: 0.68 });
      expect((await loadCheckData(robot.id, "final"))?.wiring).toEqual({ totalG: 680, guessedG: 600 });
      expect((await loadCheckData(robot.id, "basepart"))?.wiring).toBeNull();
      expect(await weighedCad(robot.id)).toMatchObject({ cadG: 40_000 });

      await setPartWeight(pdp, 500, dana.id);
      expect(await wiringWeight(robot.id)).toMatchObject({ totalG: 580, guessedG: 0 });
    });

    it("keeps the ticks of cables a new wiring didn't change", async () => {
      const [right, left] = smallWiring().data.cables;
      await store.setTicks(robot.id, [cableKey(right), cableKey(left), "c:not-there"], true, dana.id);
      await store.setTicks(robot.id, [cableKey(left)], true, dana.id); // twice is once
      await expect(store.setTicks(robot.id, ["c:not-there"], true, dana.id)).rejects.toThrow("The wiring changed");
      const next = await send((w) => (w.data.cables[0].ch = 5));
      const page = await loadWiring(robot.id, { admin: true });
      expect(page?.version).toMatchObject({ id: next.id, seq: 2, shown: false });
      const keys = allKeys(page!.data);
      expect(Object.keys(page!.ticks).filter((k) => keys.includes(k))).toEqual([cableKey(left)]);
      await store.setTicks(robot.id, [cableKey(left)], false, dana.id);
      expect(Object.keys((await loadWiring(robot.id))!.ticks)).toEqual([cableKey(right)]);
    });

    it("keeps the newest three and the one the team sees", async () => {
      for (let i = 0; i < 3; i++) await send();
      const rows = async () => (await loadWiring(robot.id, { admin: true }))!.versions.map((v) => [v.seq, v.shown]);
      expect(await rows()).toEqual([[5, false], [4, false], [3, false], [1, true]]);
      await store.hideWiring(robot.id);
      expect(await loadWiring(robot.id)).toBeNull();
      await expect(send((w) => w.lines.wires.pop())).rejects.toThrow("Not drawn");
      await expect(store.showWiring(other.id, (await loadWiring(robot.id, { admin: true }))!.version.id)).rejects.toThrow("gone");
    });
  });
