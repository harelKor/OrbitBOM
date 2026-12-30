// Runs against a real Postgres when TEST_DATABASE_URL is set. Onshape and R2 are a fake fetch.
// The shop's files are of the shape it was told to make, also while the 3D model and the pictures are
// still the ones from before a BOM update (2026-12-25).
import { randomBytes, randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const who = vi.hoisted(() => ({ member: null as unknown }));
vi.mock("@/lib/auth", async (real) => ({ ...(await real<object>()), getMember: async () => who.member }));
// The routes read the member's mode from the request's cookies; here a Build member with `work`.
vi.mock("@/lib/mode", async (real) => ({ ...(await real<object>()), getMode: async () => "build" }));
const url = process.env.TEST_DATABASE_URL;

const DID = randomBytes(12).toString("hex");
const EID = "fedcba9876543210fedcba98";
const SEID = "cccccccccccccccccccccccc";
const [V1, V2] = ["111111111111111111111111", "222222222222222222222222"];
const LENGTH: Record<string, number> = { [V1]: 0.2, [V2]: 0.25 };

function plate(X: number) {
  const [Y, Z] = [0.1, 0.003];
  const p = [[0, 0, 0], [X, 0, 0], [X, Y, 0], [0, Y, 0], [0, 0, Z], [X, 0, Z], [X, Y, Z], [0, Y, Z]].map(([x, y, z]) => ({ x, y, z }));
  const faces = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]].map(([a, b, c, d], i) => ({ id: `f${i}`, facets: [{ vertices: [p[a], p[b], p[c]] }, { vertices: [p[a], p[c], p[d]] }] }));
  return { bodies: [{ id: "A", faces, appearance: { color: [200, 200, 200] } }] };
}
// The longest side in a DXF, mm.
const long = (dxf: string) => Math.round(Math.max(...[...dxf.matchAll(/^\s*1[01]\r?\n\s*(-?[\d.]+)/gm)].map((m) => Number(m[1]))));

if (!url) describe.skip("the shop's files (database): set TEST_DATABASE_URL", () => {});
else
  describe("the shop's files (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.ONSHAPE_TOKEN_KEY = randomBytes(32).toString("base64");
    Object.assign(process.env, { R2_ENDPOINT: "https://r2.test", R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s", R2_BUCKET: "b" });
    const { db, schema } = await import("@/db");
    const { eq, like } = await import("drizzle-orm");
    const { encrypt } = await import("@/lib/crypto");
    const { batchFlatParts, CHANGED_REASON } = await import("./batchLayout");
    const { plateDxf } = await import("@/lib/drawing/plateDxf");
    const { encodeMeshes, meshesFromTessellation } = await import("@/lib/model/mesh");
    const { partKey } = await import("@/lib/model/assembly");
    const { applyPartChanges } = await import("@/lib/parts/apply");
    const { updateFab } = await import("@/lib/versions/fabUpdate");
    const { listRobotGroups } = await import("@/lib/data/groups");

    const bucket = new Map<string, Uint8Array>();
    const shapeCalls: string[] = [];
    vi.stubGlobal("fetch", async (input: string | Request, init?: RequestInit) => {
      const req = new Request(input, init);
      const u = new URL(req.url);
      if (u.host === "r2.test") {
        const key = decodeURIComponent(u.pathname.replace(/^\/b\//, ""));
        if (req.method === "PUT") bucket.set(key, new Uint8Array(await req.arrayBuffer()));
        if (req.method === "DELETE") bucket.delete(key);
        const has = bucket.has(key);
        return new Response(req.method === "HEAD" || !has ? null : (bucket.get(key) as BodyInit), { status: has || req.method === "DELETE" ? 200 : 404 });
      }
      const at = /\/v\/(\w{24})\/e\/\w+\/tessellatedfaces/.exec(u.pathname)?.[1];
      if (!at) return new Response("not found", { status: 404 });
      shapeCalls.push(at);
      return new Response(JSON.stringify(plate(LENGTH[at])));
    });

    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "File Tester", onshapeConnected: true }).returning();
    await db.insert(schema.onshapeTokens).values({ memberId: member.id, accessTokenEnc: encrypt("access"), refreshTokenEnc: encrypt("refresh"), expiresAt: new Date(Date.now() + 3600_000) });
    const [robot] = await db.insert(schema.robots).values({ name: "File bot", year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Arm", assemblyUrl: `https://cad.onshape.com/documents/${DID}/v/${V1}/e/${EID}` }).returning();
    const [part] = await db
      .insert(schema.parts)
      .values({ systemId: system.id, sourceDid: DID, sourceWvm: "v", sourceWid: V1, sourceEid: SEID, onshapePartId: "A", onshapeName: "Plate", quantity: 2, thumbnailRev: "g1", shapeSig: "1", process1: "laser", classification: "inhouse", material: "Al" })
      .returning();
    const [group] = await db.insert(schema.partGroups).values({ robotId: robot.id, name: "Laser 1", machine: "laser" }).returning();
    await db.insert(schema.groupMembers).values({ groupId: group.id, partId: part.id, keySnapshot: {} });

    const live = async () => (await db.select().from(schema.parts).where(eq(schema.parts.id, part.id)))[0];
    const shopDxf = async () => long(await plateDxf({ part: await live(), assemblyUrl: system.assemblyUrl, robotId: robot.id }, member, true, 0));
    // The BOM moves to an Onshape version; the 3D model and the pictures don't.
    const bomTo = async (vid: string, seq: number, sig: string) => {
      const [version] = await db.insert(schema.systemVersions).values({ systemId: system.id, state: "committed", seq, onshapeRef: { did: DID, vid, mv: null } as never, committedAt: new Date() }).returning();
      const snapshot = { sourceDid: DID, sourceWvm: "v", sourceWid: vid, sourceEid: SEID, onshapePartId: "A", quantity: 2, sig, studio: `d/${DID}/v/${vid}/e/${SEID}` };
      const [row] = await db.insert(schema.partVersions).values({ versionId: version.id, partId: part.id, change: "modified", snapshot: snapshot as never }).returning();
      await db.update(schema.systems).set({ currentVersionId: version.id }).where(eq(schema.systems.id, system.id));
      await db.update(schema.parts).set({ sourceWid: vid, shapeSig: sig, versionRowId: row.id }).where(eq(schema.parts.id, part.id));
    };
    const modelFile = `models/studios/${DID}/${SEID}/one.bin.gz`;
    bucket.set(modelFile, gzipSync(encodeMeshes(meshesFromTessellation(plate(LENGTH[V1]) as never))));
    await db.insert(schema.onshapeCache).values({
      key: `robot-model:${robot.id}:bom`,
      payload: { built: { rev: `g5|t|assembly|v:${V1}:${EID}::${system.id}`, builtAt: new Date().toISOString(), studios: [modelFile], placements: [{ s: 0, k: partKey(DID, SEID, "A"), t: [] }] } },
    });
    await bomTo(V1, 1, "1");
    await applyPartChanges([part.id], { status: "Released" }, { memberId: member.id, via: "ui" });

    afterAll(async () => {
      await db.delete(schema.onshapeCache).where(like(schema.onshapeCache.key, `robot-model:${robot.id}%`));
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    it("come from the 3D model while it shows the released shape, with no Onshape call", async () => {
      expect(await shopDxf()).toBe(200);
      const { parts, missing } = await batchFlatParts(group.id, member);
      expect([parts.map((p) => Math.round(Math.max(p.w, p.h))), missing]).toEqual([[200], []]);
      expect(shapeCalls).toEqual([]);
    });

    it("stay the released shape after a BOM update, and Auto Layout leaves the part out", async () => {
      await db.insert(schema.groupFiles).values({ groupId: group.id, r2Key: "x", filename: "laser.nc", type: "gcode" });
      await bomTo(V2, 2, "2");
      expect(await shopDxf()).toBe(200);
      const { parts, missing } = await batchFlatParts(group.id, member);
      expect([parts, missing.map((m) => m.reason)]).toEqual([[], [CHANGED_REASON]]);
      expect((await listRobotGroups(robot.id))[0].gcode?.olderThan).toEqual([]); // the shop still makes that shape
    });

    it("are the new shape right after Update in Shop Fab, before any picture is drawn again", async () => {
      await applyPartChanges([part.id], { doneProcess1: 1 } as never, { memberId: member.id, via: "ui" });
      // One is cut: nothing moves before someone says whether it's still good.
      expect(await updateFab(part.id, member.id)).toEqual({ ask: 1 });
      expect(await shopDxf()).toBe(200);
      expect(await updateFab(part.id, member.id, { pieces: "good" })).toEqual({});
      expect((await live()).doneProcess1).toBe(1);
      expect((await live()).thumbnailRev).toBe("g1");
      expect(await shopDxf()).toBe(250);
      const { parts, missing } = await batchFlatParts(group.id, member);
      expect([parts.map((p) => Math.round(Math.max(p.w, p.h))), missing]).toEqual([[250], []]);
      expect(shapeCalls).toEqual([V2]); // read once, then kept
      expect((await listRobotGroups(robot.id))[0].gcode?.olderThan).toEqual(["Plate"]);
    });

    it("the layout's DXF leaves no part out and follows a part that grew", async () => {
      who.member = member;
      const { GET } = await import("@/app/api/groups/[groupId]/layout-dxf/route");
      const file = async () => {
        const r = await GET(new Request("http://x"), { params: Promise.resolve({ groupId: group.id }) });
        return { status: r.status, text: await r.text() };
      };
      const xs = (dxf: string) => [...dxf.matchAll(/^\s*10\r?\n\s*(-?[\d.]+)/gm)].map((m) => Math.round(Number(m[1])));
      const save = (x: number, more = {}) =>
        db.update(schema.partGroups).set({ layoutData: { gap: 8, margin: 10, sheetKey: "auto", placements: [0, 1].map((copy) => ({ partId: part.id, copy, x: 500 + copy * x, y: 500, rotation: 0 })), ...more } as never }).where(eq(schema.partGroups.id, group.id));
      // Placed by hand with room for it: kept as it is.
      await save(300);
      expect(Math.min(...xs((await file()).text).filter((x) => x > 0))).toBeGreaterThanOrEqual(499);
      // The 250 mm part placed when it was 200 mm: its copies would be cut into each other.
      await save(210);
      const again = await file();
      expect(again.status).toBe(200);
      expect(Math.max(...xs(again.text))).toBeLessThan(499 + 210);
      expect(xs(again.text)).not.toContain(710);
      // A part with no shape to cut: said, and no file.
      const [bare] = await db.insert(schema.parts).values({ systemId: system.id, onshapeName: "Bare", quantity: 1, process1: "laser", classification: "inhouse", material: "Al", designState: "Released" }).returning();
      await db.insert(schema.groupMembers).values({ groupId: group.id, partId: bare.id, keySnapshot: {} });
      const refused = await file();
      expect([refused.status, refused.text]).toEqual([409, expect.stringContaining("Bare")]);
      await db.delete(schema.parts).where(eq(schema.parts.id, bare.id));
      await db.update(schema.partGroups).set({ layoutData: null }).where(eq(schema.partGroups.id, group.id));
    });

    it("an Onshape layout is out of date once its parts, sheet or batch moved", async () => {
      const old = async (onshape: object, sig = "a") => {
        await db.update(schema.partGroups).set({ layoutData: { sig, onshape: { url: "u", createdAt: new Date().toISOString(), sig: "a", parts: [part.id], ...onshape } } as never }).where(eq(schema.partGroups.id, group.id));
        return (await listRobotGroups(robot.id))[0].onshapeLayoutOld;
      };
      expect(await old({})).toBe(false);
      expect(await old({ createdAt: "2020-01-01T00:00:00Z" })).toBe(true); // before the part was locked
      expect(await old({}, "b")).toBe(true); // moved in Auto Layout since
      expect(await old({ parts: [randomUUID()] })).toBe(true); // other parts in the batch
      expect(await old({ sig: undefined, parts: undefined })).toBe(false); // pushed before these were kept
    });

    it("Make again starts every piece over at the new shape", async () => {
      await applyPartChanges([part.id], { doneProcess1: 2 } as never, { memberId: member.id, via: "ui" });
      await db.update(schema.parts).set({ shapeSig: "3" }).where(eq(schema.parts.id, part.id));
      expect(await updateFab(part.id, member.id, { pieces: "again" })).toEqual({});
      const now = await live();
      expect([now.designState, now.doneProcess1, now.releasedSnapshot?.shapeSig]).toEqual(["Reproduction", 0, "3"]);
    });
  });
