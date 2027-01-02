// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { emptyGuide, newShot, type StepGuide } from "./guide";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;
const deletedKeys: string[] = [];
vi.mock("@/lib/storage/r2", async (original) => ({
  ...(await original<object>()),
  deleteObject: async (key: string) => void deletedKeys.push(key),
  imageUrl: async (key: string) => `https://r2.test/${key}`,
}));
// The kept 3D model: a plate and two bolts, `plate` metres along x.
const at = { plate: 0, gone: false };
const place = (x: number) => [1, 0, 0, x, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
vi.mock("@/lib/model/build", async (original) => ({
  ...(await original<object>()),
  robotModel: async () => ({ builtAt: "", studios: ["f"], keys: ["file"], groups: [], placements: [{ s: 0, k: "d:e:P1", o: "a", t: place(at.plate) }, { s: 0, k: "d:e:P2", o: "b", t: place(0.2) }, { s: 0, k: "d:e:P2", o: "c", t: place(0.4) }], sketches: [] }),
}));
vi.mock("@/lib/model/spread", async (original) => ({
  ...(await original<object>()),
  keptBoxes: async () => (at.gone ? null : { P1: [0, 0, 0, 0.1, 0.1, 0.006], P2: [0, 0, 0, 0.005, 0.005, 0.02] }),
}));

if (!url) describe.skip("What builders ask (database): set TEST_DATABASE_URL", () => {});
else
  describe("What builders ask, and pictures drawn again (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { saveStep, askAbout, answerAsks, proposePictures, settlePictures, picturesHold, fillStills } = await import("./steps");
    const { stepChanges } = await import("./drawnSave");
    const { loadAssembly } = await import("@/lib/data/assembly");

    const people = await db.insert(schema.members).values(["Noa Levi", "Dan"].map((name) => ({ userId: randomUUID(), email: `${randomUUID()}@t.org`, name, team: "build" as const }))).returning();
    const [noa, dan] = people.map((p) => p.id);
    const [robot] = await db.insert(schema.robots).values({ name: "Ask bot", year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();
    await db.insert(schema.parts).values([
      { systemId: system.id, sourceDid: "d", sourceEid: "e", onshapePartId: "P1", onshapeName: "Plate", shapeSig: "1" },
      { systemId: system.id, sourceDid: "d", sourceEid: "e", onshapePartId: "P2", onshapeName: "Bolt", quantity: 2 },
    ]);
    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      for (const p of people) await db.delete(schema.members).where(eq(schema.members.id, p.id));
    });
    const key = () => `assembly-stills/${randomUUID()}.jpg`;
    const shots = (...texts: string[]): StepGuide => ({ ...emptyGuide(), shots: texts.map((en) => ({ ...newShot(null), text: { en, he: "" }, imageKey: key() })) });
    const base = { systemId: system.id, subCode: null, kind: "step" as const, subRef: null, title: "Plate on", body: "", critical: false, partKeys: ["d:e:P1", "d:e:P2"], camera: null, imageKey: null };
    const first = shots("Plate in", "Bolts in");
    const { id } = await saveStep(robot.id, noa, { ...base, guide: first });
    const [one, two] = first.shots;
    const load = async (opts = {}) => await loadAssembly(robot.id, { working: true, ...opts });
    const asks = async () => (await load()).asks?.[id] ?? [];

    it("keeps one open question a member and a picture, and takes it back", async () => {
      await askAbout(robot.id, noa, id, one.id, "see");
      await askAbout(robot.id, noa, id, one.id, "which");
      await askAbout(robot.id, dan, id, one.id, "which");
      await askAbout(robot.id, dan, id, two.id, "fit");
      expect(await asks()).toEqual([
        { shot: one.id, kind: "which", member: noa, by: "Noa" },
        { shot: one.id, kind: "which", member: dan, by: "Dan" },
        { shot: two.id, kind: "fit", member: dan, by: "Dan" },
      ]);
      expect((await loadAssembly(robot.id)).asks).toBeUndefined();
      await askAbout(robot.id, dan, id, two.id, null);
      await answerAsks(robot.id, id, one.id);
      expect(await asks()).toEqual([]);
      await expect(askAbout(robot.id, dan, id, "another", "fit")).rejects.toThrow("changed");
      await expect(askAbout(robot.id, dan, randomUUID(), one.id, "fit")).rejects.toThrow("gone");
    });

    it("holds the pictures drawn again until CAD takes them, and answers what was asked about the old ones", async () => {
      await askAbout(robot.id, dan, id, one.id, "see");
      await askAbout(robot.id, dan, id, two.id, "fit");
      const next = { ...shots("Plate in, from below"), shots: [...shots("Plate in, from below").shots, two] };
      await proposePictures(robot.id, id, next);
      const of = async (opts = {}) => (await load(opts)).steps.find((s) => s.id === id)!;
      expect((await of()).guide!.shots.map((s) => s.text.en)).toEqual(["Plate in", "Bolts in"]);
      expect((await of()).next).toBeUndefined();
      expect((await of({ drafts: true })).next!.shots.map((s) => s.text.en)).toEqual(["Plate in, from below", "Bolts in"]);
      expect(deletedKeys).toEqual([]);
      // Their stills are drawn into them, not into the ones everyone sees.
      const drawn = key();
      await fillStills(robot.id, id, { shots: { [next.shots[0].id]: drawn }, sigs: { [next.shots[0].id]: "a" }, was: { [next.shots[0].id]: next.shots[0].imageKey }, next: true });
      expect((await of({ drafts: true })).next!.shots[0].imageKey).toBe(drawn);
      expect((await of()).guide!.shots[0].imageKey).toBe(one.imageKey);

      await settlePictures(robot.id, id, true);
      expect((await of({ drafts: true })).next).toBeUndefined();
      expect((await of()).guide!.shots.map((s) => s.text.en)).toEqual(["Plate in, from below", "Bolts in"]);
      expect((await of()).imageKey).toBe(drawn);
      expect((await asks()).map((a) => a.shot)).toEqual([two.id]); // that picture stayed
      expect(deletedKeys).toContain(one.imageKey);
      expect(deletedKeys).not.toContain(two.imageKey);
      await expect(settlePictures(robot.id, id, true)).rejects.toThrow("waiting");

      // Dropped: the old ones stay, with what was asked.
      const other = shots("Another");
      await proposePictures(robot.id, id, other);
      await settlePictures(robot.id, id, false);
      expect((await of({ drafts: true })).guide!.shots).toHaveLength(2);
      expect(await asks()).toHaveLength(1);
      expect(deletedKeys).toContain(other.shots[0].imageKey);

      // Saved by CAD in the editor meanwhile: theirs wins.
      await proposePictures(robot.id, id, shots("Late"));
      await saveStep(robot.id, noa, { ...base, id, guide: shots("By hand") });
      expect((await of({ drafts: true })).next).toBeUndefined();
      expect(await asks()).toEqual([]);
    });

    it("says what CAD changed since the pictures, until somebody looked", async () => {
      const changes = async () => stepChanges(robot.id, await loadAssembly(robot.id, { drafts: true }));
      expect(await changes()).toEqual({}); // nothing kept yet: kept as it is now
      at.plate = 0.02;
      expect(await changes()).toEqual({ [id]: [{ name: "Plate", how: "moved" }] });
      at.gone = true; // the files couldn't be read: no guess
      expect(await changes()).toEqual({});
      at.gone = false;
      await picturesHold(robot.id, id);
      expect(await changes()).toEqual({});
      await db.update(schema.parts).set({ shapeSig: "2" }).where(eq(schema.parts.onshapePartId, "P1"));
      expect(await changes()).toEqual({ [id]: [{ name: "Plate", how: "shape" }] });
      await saveStep(robot.id, noa, { ...base, id, guide: shots("Looked") });
      expect(await changes()).toEqual({});
    });
  });
