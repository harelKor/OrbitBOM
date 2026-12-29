// Runs against a real Postgres when TEST_DATABASE_URL is set.
// Commit with "Update 3D views": the 3D is on the new BOM version before Onshape is asked for its
// version, which can take minutes, so a restart meanwhile doesn't leave it on the old one.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

const url = process.env.TEST_DATABASE_URL;
const release = vi.hoisted(() => vi.fn());
const who = vi.hoisted(() => ({ member: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/later", () => ({ afterResponse: async () => {} }));
vi.mock("@/lib/auth", () => ({ requireMember: async () => who.member }));
vi.mock("@/lib/mode", () => ({ getMode: async () => "edit", requireCapability: async () => who.member, statusChangeDenied: async () => null }));
vi.mock("@/lib/versions/onshapeName", () => ({ releaseBomVersion: release }));

if (!url) describe.skip("Commit's 3D pin (database): set TEST_DATABASE_URL", () => {});
else
  describe("Commit's 3D pin (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { commitChanges } = await import("@/app/(app)/versions-actions");
    const hex = () => randomUUID().replace(/-/g, "").slice(0, 24);
    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Commit Tester" }).returning();
    who.member = member;
    const [robot] = await db.insert(schema.robots).values({ name: "Pin bot", year: 2027 }).returning();
    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    it.each([true, false])("Update 3D views %s", async (update3d) => {
      const [did, eid, mv] = [hex(), hex(), hex()];
      const [s] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Arm", assemblyUrl: `https://cad.onshape.com/documents/${did}/w/${hex()}/e/${eid}` }).returning();
      const bom = [{ sourceDid: did, sourceWid: null, sourceWvm: "w", sourceEid: hex(), onshapePartId: "P1", onshapeName: "Plate", partNumber: null, description: null, material: null, onshapeMaterial: null, quantity: 1, process1: null, process2: null }];
      const { partKey } = await import("@/lib/onshape/bom");
      const changes = [{ key: partKey(bom[0]), partId: null, change: "added" as const, name: "Plate", partNumber: null, fields: {}, geometry: false }];
      const [draft] = await db.insert(schema.systemVersions).values({ systemId: s.id, state: "draft", onshapeRef: { did, mv }, changes, rows: { bom, sigs: {}, partSigs: {}, unknownMachines: [], held: [], collisions: [] } }).returning();
      const pin = async () => (await db.select().from(schema.systems).where(eq(schema.systems.id, s.id)))[0].modelRef;
      let during: unknown = "not asked";
      release.mockImplementationOnce(async () => {
        during = await pin();
        return {};
      });
      const r = await commitChanges(s.id, draft.id, draft.detectedAt.toISOString(), "", undefined, [], update3d);
      expect(r.error).toBeUndefined();
      const want = update3d ? { wvm: "m", wvmid: mv } : null;
      expect(during).toEqual(want);
      expect(await pin()).toEqual(want);
    });
  });
