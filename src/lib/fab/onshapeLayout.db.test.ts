// Runs against a real Postgres when TEST_DATABASE_URL is set. Onshape is a fake fetch that, like the
// real one, places another document's parts only from a version.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const flats: { partId: string }[] = [];
vi.mock("@/lib/fab/batchLayout", () => ({ batchFlatParts: async () => ({ parts: flats, missing: [] }) }));
const url = process.env.TEST_DATABASE_URL;

const hex = () => randomBytes(12).toString("hex");
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

if (!url) describe.skip("Onshape Layout (database): set TEST_DATABASE_URL", () => {});
else
  describe("Onshape Layout (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.ONSHAPE_TOKEN_KEY = randomBytes(32).toString("base64");
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { encrypt } = await import("@/lib/crypto");
    const { pushOnshapeLayout } = await import("./onshapeLayout");
    const { onshapeClient } = await import("@/lib/onshape/client");

    const [LDID, LWID, SEID] = [hex(), hex(), hex()];
    const A = { did: hex(), wid: hex(), mv: hex(), vid: hex() }; // Update BOM made a version at this state
    const B = { did: hex(), wid: hex(), mv: hex(), vid: hex() }; // no version there yet
    const calls: string[] = [];
    let sent: { documentId: string; versionId?: string }[] = [];
    let canMakeVersions = true;
    vi.stubGlobal("fetch", async (input: string | Request, init?: RequestInit) => {
      const req = new Request(input, init);
      const path = new URL(req.url).pathname.replace("/api/v10/", "");
      calls.push(`${req.method} ${path}`);
      const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
      if (path === `documents/d/${B.did}/versions`) {
        if (req.method === "GET") return json([{ id: hex(), microversion: hex() }]);
        if (!canMakeVersions) return json({ message: "no" }, 403);
        expect(await req.json()).toMatchObject({ workspaceId: B.wid, microversionId: B.mv });
        return json({ id: B.vid, name: "Batch - CNC 1" });
      }
      if (req.method === "POST" && path === `assemblies/d/${LDID}/w/${LWID}`) return json({ id: hex() });
      if (path.endsWith("/transformedinstances")) {
        const body = (await req.json()) as { transformGroups: { instances: { documentId: string; versionId?: string }[] }[] };
        sent = body.transformGroups.map((g) => g.instances[0]);
        return sent.every((i) => i.versionId) ? json({}) : json({ message: "Must reference a version" }, 400);
      }
      if (path.startsWith("assemblies/")) return json({ rootAssembly: { instances: [] } });
      return json({}, 404);
    });

    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Layout Tester", onshapeConnected: true }).returning();
    await db.insert(schema.onshapeTokens).values({ memberId: member.id, accessTokenEnc: encrypt("access"), refreshTokenEnc: encrypt("refresh"), expiresAt: new Date(Date.now() + 3600_000) });
    const [robot] = await db.insert(schema.robots).values({ name: "Layout bot", year: 2027, layoutsDocumentUrl: `https://cad.onshape.com/documents/${LDID}/w/${LWID}`, layoutsDocumentId: LDID, layoutsWorkspaceId: LWID }).returning();
    const [group] = await db.insert(schema.partGroups).values({ robotId: robot.id, name: "CNC 1", machine: "cnc" }).returning();
    for (const [i, d] of [A, B].entries()) {
      const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: `S${i}`, assemblyUrl: `https://cad.onshape.com/documents/${d.did}/w/${d.wid}/e/${hex()}` }).returning();
      if (d === A) await db.insert(schema.systemVersions).values({ systemId: system.id, state: "committed", seq: 1, onshapeRef: { did: A.did, mv: A.mv, vid: A.vid } });
      const [part] = await db
        .insert(schema.parts)
        .values({ systemId: system.id, sourceDid: d.did, sourceWvm: "w", sourceWid: d.wid, sourceEid: SEID, onshapePartId: "P", onshapeName: `Plate ${i}`, quantity: 1, releasedSnapshot: { studio: `d/${d.did}/m/${d.mv}/e/${SEID}`, onshapePartId: "P", quantity: 1 } as never })
        .returning();
      await db.insert(schema.groupMembers).values({ groupId: group.id, partId: part.id, keySnapshot: {} });
      flats.push({ partId: part.id, w: 100, h: 50, quantity: 1, flatten: IDENTITY } as never);
    }
    const placements = flats.map((f, i) => ({ partId: f.partId, copy: 0, x: 10, y: 10 + i * 60, rotation: 0 }));
    const push = () => pushOnshapeLayout(onshapeClient(member.id, "https://cad.onshape.com"), group.id, placements);
    beforeEach(() => void (calls.length = 0));

    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
      await db.delete(schema.onshapeCache).where(eq(schema.onshapeCache.key, `version-at:${B.did}:${B.mv}`));
      await db.delete(schema.onshapeCache).where(eq(schema.onshapeCache.key, `doc-versions:${B.did}`));
    });

    it("leaves out the parts of a document it can't make a version in", async () => {
      canMakeVersions = false;
      expect(await push()).toMatchObject({ copies: 1, skipped: ["Plate 1"] });
      canMakeVersions = true;
    });

    it("places other documents' released parts from the version at their state", async () => {
      expect(await push()).toMatchObject({ copies: 2, skipped: [], live: [] });
      expect(sent.map((i) => [i.documentId, i.versionId])).toEqual([[A.did, A.vid], [B.did, B.vid]]);
      // Update BOM's version is known already; the other document's is made once.
      expect(calls.filter((c) => c.includes(A.did))).toEqual([]);
      expect(calls.filter((c) => c.includes(B.did))).toEqual([`GET documents/d/${B.did}/versions`, `POST documents/d/${B.did}/versions`]);
      calls.length = 0;
      await push();
      expect(calls.filter((c) => c.includes(B.did))).toEqual([]);
    });
  });
