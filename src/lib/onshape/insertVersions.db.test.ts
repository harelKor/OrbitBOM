// Runs against a real Postgres when TEST_DATABASE_URL is set.
// Insert takes a system's parts at its newest CAD update, or at its BOM version when only its BOM
// was ever updated (Harel, 2026-12-24).
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("insert versions (database): set TEST_DATABASE_URL", () => {});
else
  describe("insert versions (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { insertParts, newestCadVersionsOf } = await import("./insert");

    const hex = () => randomUUID().replace(/-/g, "").slice(0, 24);
    const [robot] = await db.insert(schema.robots).values({ name: `Insert bot ${hex()}`, year: 2027 }).returning();
    // A system whose current BOM version was read at `at` in its own document.
    const system = async (name: string, at: { vid?: string; mv?: string }) => {
      const did = hex();
      const [s] = await db.insert(schema.systems).values({ robotId: robot.id, name, assemblyUrl: `https://cad.onshape.com/documents/${did}/w/${hex()}/e/${hex()}` }).returning();
      const [v] = await db.insert(schema.systemVersions).values({ systemId: s.id, state: "committed", seq: 3, onshapeRef: { did, mv: at.mv ?? null, vid: at.vid }, committedAt: new Date("2026-12-20T10:00:00Z") }).returning();
      await db.update(schema.systems).set({ currentVersionId: v.id }).where(eq(schema.systems.id, s.id));
      return { id: s.id, did };
    };
    const cad = (s: { id: string; did: string }, vid: string | null, label: string, at: { createdAt?: Date; microversion?: string } = {}) =>
      db.insert(schema.cadUpdates).values({ systemId: s.id, robotId: robot.id, did: s.did, microversion: hex(), onshapeVersionId: vid, label, model: "final", createdAt: new Date("2026-12-21T10:00:00Z"), ...at });
    afterAll(() => db.delete(schema.robots).where(eq(schema.robots.id, robot.id)));

    // Onshape fails a second Derive of the same tab and version in one Part Studio (2027-01-01).
    it("adds to the Derive that's there instead of making a second one", async () => {
      const [member] = await db.insert(schema.members).values({ userId: randomUUID(), name: "Insert tester", email: `${hex()}@example.test` }).returning();
      const s = await system("600 Joined", { mv: hex() });
      const [eid, from, versionId] = [hex(), hex(), hex()];
      const features: unknown[] = [];
      const sent: string[] = [];
      const client = {
        json: async (path: string, init?: { body?: string }) => {
          if (path.startsWith("documents/")) return [{ id: from, microversionId: hex() }];
          if (!init) return { features, serializationVersion: "1", sourceMicroversion: "m" };
          const feature = { ...JSON.parse(init.body!).feature, featureId: "F1" };
          features.splice(0, 1, feature);
          sent.push(path.split("/").at(-1)!);
          return { feature };
        },
      } as never;
      const target = { baseUrl: "https://cad.onshape.com", did: hex(), wvm: "w" as const, wvmid: hex(), eid, kind: "partstudio" as const };
      const put = (ids: string[]) => insertParts(client, target, ids.map((partId) => ({ did: s.did, eid: from, partId, versionId })), { label: "600", featureName: "From 600", systemId: s.id, systemVersionId: versionId, model: "final", memberId: member.id });
      expect((await put(["A", "B"])).inserted).toBe(2);
      const again = await put(["B", "C"]);
      expect(again).toEqual({ inserted: 1, skipped: ["1 already in this Part Studio"] });
      expect((await put(["C"])).inserted).toBe(0);
      expect(sent).toEqual(["features", "F1"]); // one Derive made, then added to
      const rows = await db.select().from(schema.onshapeInserts).where(eq(schema.onshapeInserts.targetDid, target.did));
      expect(rows.map((r) => [r.createdIds, r.partIds])).toEqual([[["F1"], ["A", "B", "C"]]]);
      await db.delete(schema.onshapeInserts).where(eq(schema.onshapeInserts.targetDid, target.did));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });


    it("uses the BOM version only when there is no CAD update", async () => {
      const [bomVid, cadVid] = [hex(), hex()];
      const bomOnly = await system("BOM only", { vid: bomVid });
      const both = await system("Both", { vid: hex() });
      await cad(both, cadVid, "V9");
      const sub = await system("Sub-version", { vid: hex() });
      await cad(sub, null, "V9 v1");
      const unversioned = await system("Microversion", { mv: hex() });

      const got = await newestCadVersionsOf({ robotId: robot.id }, "final");
      expect(got.get(bomOnly.id)).toMatchObject({ versionId: bomVid, bom: true, at: new Date("2026-12-20T10:00:00Z") });
      expect(got.get(both.id)).toMatchObject({ versionId: cadVid, label: "V9", bom: false });
      expect(got.has(sub.id)).toBe(false);
      expect(got.has(unversioned.id)).toBe(false);
      expect((await newestCadVersionsOf({ systemIds: [bomOnly.id] }, "final")).get(bomOnly.id)?.versionId).toBe(bomVid);
      expect((await newestCadVersionsOf({ robotId: robot.id }, "basepart")).size).toBe(0);
    });

    it("uses the BOM version when the BOM was updated after the CAD, unless it's the same state", async () => {
      const before = new Date("2026-12-19T10:00:00Z");
      const [later, same, sub] = [hex(), hex(), hex()];
      const mv = hex();
      const a = await system("BOM later", { vid: later });
      await cad(a, hex(), "V9", { createdAt: before });
      const b = await system("Same state", { vid: hex(), mv });
      await cad(b, same, "V9", { createdAt: before, microversion: mv });
      const c = await system("BOM after a sub-version", { vid: sub });
      await cad(c, null, "V9 v1", { createdAt: before });
      const got = await newestCadVersionsOf({ systemIds: [a.id, b.id, c.id] }, "final");
      expect([a, b, c].map((s) => got.get(s.id)?.versionId)).toEqual([later, same, sub]);
      expect(got.get(b.id)).toMatchObject({ label: "V9", bom: false });
    });
  });
