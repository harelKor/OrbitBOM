// Runs against a real Postgres when TEST_DATABASE_URL is set. Onshape is a fake fetch.
// Robot B and Robot A on two branches of one document (plan/onshape-branches.md, Harel 2026-12-16).
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

const DID = "5123456789abcdef01234567";
const WA = "a1abcdef0123456789abcdef"; // the Robot A branch's workspace
const WB = "b1abcdef0123456789abcdef"; // the Robot B branch's workspace
const EID = "dedcba9876543210fedcba98";
const S1 = "e00000000000000000000001";

if (!url) describe.skip("Onshape branches (database): set TEST_DATABASE_URL", () => {});
else
  describe("Onshape branches (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.ONSHAPE_TOKEN_KEY = randomBytes(32).toString("base64");
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const { encrypt } = await import("@/lib/crypto");
    const { checkSystem } = await import("./detect");
    const { releaseBomVersion } = await import("./onshapeName");
    const { docVersionsKey, keptDocVersions } = await import("./docVersions");
    const { loadSystemReview } = await import("@/lib/data/cadReview");

    const onshape: string[] = [];
    // V1 on main; Robot B branched from it (B1); Robot A went on later (A1), so A1 is the document's newest.
    let versions: { id: string; name: string; createdAt: string; parent: string | null }[] = [
      { id: "v1", name: "V1", createdAt: "2027-01-01T10:00:00Z", parent: null },
      { id: "b1", name: "ROBOT B - V1", createdAt: "2027-01-02T10:00:00Z", parent: "v1" },
      { id: "a1", name: "ROBOT A - V1", createdAt: "2027-01-03T10:00:00Z", parent: "v1" },
    ];
    let workspaces = [
      { id: WA, name: "Robot A", parent: "a1" },
      { id: WB, name: "Robot B", parent: "b1" },
    ];
    vi.stubGlobal("fetch", async (input: string | Request, init?: RequestInit) => {
      const req = new Request(input, init);
      const path = new URL(req.url).pathname.replace(/^\/api\/v\d+\//, "");
      onshape.push(`${req.method} ${path}`);
      const json = (b: unknown) => new Response(JSON.stringify(b));
      if (path.endsWith("/currentmicroversion")) return json({ microversion: "mv1" });
      if (path === `documents/d/${DID}/workspaces`) return json(workspaces);
      if (path === `documents/d/${DID}/versions` && req.method === "POST") {
        const sent = (await req.json()) as { name: string; workspaceId: string };
        const made = { id: "b2", name: sent.name, createdAt: "2027-01-04T10:00:00Z", parent: workspaces.find((w) => w.id === sent.workspaceId)!.parent };
        versions = [...versions, made];
        workspaces = workspaces.map((w) => (w.id === sent.workspaceId ? { ...w, parent: made.id } : w));
        return json(made);
      }
      if (path === `documents/d/${DID}/versions`) return json(versions);
      if (path.startsWith("assemblies/") && path.endsWith("/bom")) {
        const v = path.match(/\/[vw]\/(\w+)\//)?.[1] ?? "?";
        return json({
          headers: [
            { id: "n", name: "Name" },
            { id: "q", name: "Quantity" },
          ],
          rows: [{ itemSource: { documentId: DID, elementId: S1, partId: "P1", wvmType: "v", wvmId: v }, headerIdToValue: { n: "Plate", q: 1 } }],
        });
      }
      return new Response("not found", { status: 404 });
    });

    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Branch Tester", onshapeConnected: true, team: "cad" }).returning();
    await db.insert(schema.onshapeTokens).values({ memberId: member.id, accessTokenEnc: encrypt("access"), refreshTokenEnc: encrypt("refresh"), expiresAt: new Date(Date.now() + 3600_000) });
    const robots = await db
      .insert(schema.robots)
      .values([
        { name: "Branch bot B", year: 2027, kind: "robot_b" },
        { name: "Branch bot A", year: 2027, kind: "robot_a" },
      ])
      .returning();
    const [robotB, robotA] = robots;
    const link = (wid: string) => `https://cad.onshape.com/documents/${DID}/w/${wid}/e/${EID}`;
    const [sysB] = await db.insert(schema.systems).values({ robotId: robotB.id, name: "Intake", assemblyUrl: link(WB), followVersions: true }).returning();
    const [sysA] = await db.insert(schema.systems).values({ robotId: robotA.id, name: "Intake", assemblyUrl: link(WA), followVersions: true }).returning();
    afterAll(async () => {
      await db.delete(schema.robots).where(inArray(schema.robots.id, robots.map((r) => r.id)));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
      await db.delete(schema.onshapeCache).where(eq(schema.onshapeCache.key, docVersionsKey(DID)));
    });

    it("each robot follows its own branch's newest version, not the document's", async () => {
      onshape.length = 0;
      const b = await checkSystem(sysB.id, member.id);
      expect(b.draft?.onshape).toMatch(/ROBOT B - V1/);
      // The workspaces are read once with the list.
      expect(onshape.slice(0, 3)).toEqual([`GET documents/d/${DID}/versions`, `GET documents/d/${DID}/workspaces`, expect.stringContaining(`assemblies/d/${DID}/v/b1/e/${EID}/bom`)]);

      onshape.length = 0;
      const a = await checkSystem(sysA.id, member.id);
      expect(a.draft?.onshape).toMatch(/ROBOT A - V1/);
      // Same list: the kept workspaces still hold, no second read.
      expect(onshape.slice(0, 2)).toEqual([`GET documents/d/${DID}/versions`, expect.stringContaining(`assemblies/d/${DID}/v/a1/e/${EID}/bom`)]);
    });

    it("the CAD page's tree shows only the system's own branch", async () => {
      const kept = await keptDocVersions(DID);
      expect(kept?.all.map((v) => v.id)).toEqual(["v1", "b1", "a1"]);
      const review = await loadSystemReview(sysB.id);
      const names = review!.tree.map((n) => n.name);
      expect(names).not.toContain("ROBOT A - V1");
    });

    it("Update BOM's release version is named and numbered on the robot's branch", async () => {
      // A Robot B system linked to its workspace (not following versions) makes a version on commit.
      const [sys] = await db.insert(schema.systems).values({ robotId: robotB.id, name: "Shooter", assemblyUrl: link(WB) }).returning();
      const [v] = await db.insert(schema.systemVersions).values({ systemId: sys.id, state: "committed", seq: 1, onshapeRef: { mv: "mv1", did: DID } }).returning();
      // A part the shop has at this version since before Onshape's own was made.
      const lock = { name: "Plate", quantity: 1, material: null, thumbnailRev: null, shapeSig: null, studio: null, onshapePartId: null, flatPartId: null, versionLabel: "#1", versionName: null, status: "Released", at: "2027-01-04T09:00:00Z" };
      const [part] = await db.insert(schema.parts).values({ systemId: sys.id, onshapeName: "Plate", releasedVersionId: v.id, releasedSnapshot: lock }).returning();
      onshape.length = 0;
      const r = await releaseBomVersion(sys.id, v.id, "", { id: member.id, onshapeConnected: true });
      expect(r.note).toBeUndefined();
      const [named] = await db.select().from(schema.parts).where(eq(schema.parts.id, part.id));
      expect(named.releasedSnapshot).toEqual({ ...lock, versionLabel: r.label });
      expect(r.label).toBe("ROBOT B - V2");
      expect(versions.at(-1)).toMatchObject({ id: "b2", name: "ROBOT B - V2 BOM release", parent: "b1" });
      // The made version is Robot B's newest now, without reading the workspaces again.
      const kept = await keptDocVersions(DID, { wid: WB, prefix: "ROBOT B - " });
      expect(kept?.versions.map((x) => x.id)).toEqual(["v1", "b1", "b2"]);
      expect(kept?.prefix).toBe("ROBOT B - ");
    });
  });
