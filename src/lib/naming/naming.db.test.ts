// Runs against a real Postgres when TEST_DATABASE_URL is set. Onshape is a fake fetch.
// Part naming (plan/part-naming.md): Rename in Onshape and Robot A's letter bump.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

const DID = "6123456789abcdef01234567"; // the Final's document (Robot A's branch workspace below)
const WID = "c9abcdef0123456789abcdef";
const EID = "eedcba9876543210fedcba98";
const STUDIO = "f00000000000000000000001";
const LINKED = "7123456789abcdef01234567"; // a Part Studio in another document
const LINKED_WS = "d9abcdef0123456789abcdef";
const YEAR = 2091; // no other test's season

if (!url) describe.skip("part naming (database): set TEST_DATABASE_URL", () => {});
else
  describe("part naming (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.ONSHAPE_TOKEN_KEY = randomBytes(32).toString("base64");
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const { encrypt } = await import("@/lib/crypto");
    const { renameInOnshape } = await import("@/lib/onshape/rename");
    const { suggestLetterBumps, BUMP_REASON } = await import("./bump");
    const { approveReviews, rejectReviews } = await import("@/lib/review/review");

    const onshape: { method: string; path: string; body?: unknown }[] = [];
    // Set to a number: the POSTs after that many answer 402 (the Onshape plan's calls are used up).
    let quotaAfter: number | null = null;
    vi.stubGlobal("fetch", async (input: string | Request, init?: RequestInit) => {
      const req = new Request(input, init);
      const path = new URL(req.url).pathname.replace(/^\/api\/v\d+\//, "");
      const body = req.method === "POST" ? await req.json() : undefined;
      onshape.push({ method: req.method, path, body });
      const json = (b: unknown) => new Response(JSON.stringify(b));
      if (path === `documents/${LINKED}`) return json({ defaultWorkspace: { id: LINKED_WS } });
      if (path.startsWith("metadata/") && req.method === "GET") return json({ properties: [{ name: "Part number", propertyId: "pn" }, { name: "Name", propertyId: "name-prop" }] });
      if (path.startsWith("metadata/") && req.method === "POST") {
        if (quotaAfter !== null && onshape.filter((c) => c.method === "POST").length > quotaAfter) return new Response("quota", { status: 402 });
        return json({});
      }
      return new Response("not found", { status: 404 });
    });

    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Namer", onshapeConnected: true, team: "cad" }).returning();
    await db.insert(schema.onshapeTokens).values({ memberId: member.id, accessTokenEnc: encrypt("access"), refreshTokenEnc: encrypt("refresh"), expiresAt: new Date(Date.now() + 3600_000) });
    const [robotA] = await db.insert(schema.robots).values({ name: "Naming A", year: YEAR, kind: "robot_a" }).returning();
    const [robotB] = await db.insert(schema.robots).values({ name: "Naming B", year: YEAR, kind: "robot_b" }).returning();
    const [sysA] = await db.insert(schema.systems).values({ robotId: robotA.id, name: "Intake", assemblyUrl: `https://cad.onshape.com/documents/${DID}/w/${WID}/e/${EID}` }).returning();
    const [sysB] = await db.insert(schema.systems).values({ robotId: robotB.id, name: "Intake" }).returning();
    afterAll(async () => {
      await db.delete(schema.robots).where(inArray(schema.robots.id, [robotA.id, robotB.id]));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
      await db.delete(schema.onshapeCache).where(inArray(schema.onshapeCache.key, ["metadata:name-property", `default-workspace:${LINKED}`]));
    });

    it("renames parts in their workspace: the robot's own branch, or a linked document's", async () => {
      const [own, linked, same] = await db
        .insert(schema.parts)
        .values([
          { systemId: sysA.id, sourceDid: DID, sourceWid: "v1", sourceWvm: "v", sourceEid: STUDIO, onshapePartId: "JHD", onshapeName: "Plate", displayName: "1690-91-310-01A" },
          { systemId: sysA.id, sourceDid: LINKED, sourceWid: "v9", sourceWvm: "v", sourceEid: STUDIO, onshapePartId: "JKD", onshapeName: "Spacer", displayName: "1690-91-310-02A" },
          { systemId: sysA.id, sourceDid: DID, sourceWid: "v1", sourceWvm: "v", sourceEid: STUDIO, onshapePartId: "JLD", onshapeName: "1690-91-310-03A", displayName: null },
        ])
        .returning();
      onshape.length = 0;
      const r = await renameInOnshape(member.id, [own.id, linked.id, same.id]);
      expect(r).toMatchObject({ renamed: 2, failed: [] });
      // The parts may go in either order: the name property's id is read once (from whichever part
      // goes first), the linked document's workspace once, then one POST per part.
      const calls = onshape.map((c) => `${c.method} ${c.path}`);
      const ownPost = `POST metadata/d/${DID}/w/${WID}/e/${STUDIO}/p/JHD`;
      const linkedPost = `POST metadata/d/${LINKED}/w/${LINKED_WS}/e/${STUDIO}/p/JKD`;
      expect(calls).toHaveLength(4);
      expect(calls.filter((c) => c.startsWith("POST")).sort()).toEqual([ownPost, linkedPost].sort());
      expect(calls.filter((c) => c.startsWith("GET metadata/"))).toHaveLength(1);
      expect(calls.indexOf(`GET documents/${LINKED}`)).toBeGreaterThanOrEqual(0);
      expect(calls.indexOf(`GET documents/${LINKED}`)).toBeLessThan(calls.indexOf(linkedPost));
      expect(onshape[calls.indexOf(ownPost)].body).toEqual({ jsonType: "metadata-part", partId: "JHD", properties: [{ value: "1690-91-310-01A", propertyId: "name-prop" }] });
      const rows = await db.select({ id: schema.parts.id, pushedName: schema.parts.pushedName }).from(schema.parts).where(inArray(schema.parts.id, [own.id, linked.id]));
      expect(rows.map((x) => x.pushedName).sort()).toEqual(["1690-91-310-01A", "1690-91-310-02A"]);
      // The property id and the linked document's workspace are kept: the next rename is 1 call.
      onshape.length = 0;
      await db.update(schema.parts).set({ displayName: "1690-91-310-02B" }).where(eq(schema.parts.id, linked.id));
      await renameInOnshape(member.id, [linked.id]);
      expect(onshape.map((c) => c.method)).toEqual(["POST"]);
    });

    it("stops when Onshape's calls run out and answers how many were renamed", async () => {
      const made = await db
        .insert(schema.parts)
        .values(["04", "05", "06"].map((n) => ({ systemId: sysA.id, sourceDid: DID, sourceWid: WID, sourceWvm: "w", sourceEid: STUDIO, onshapePartId: `J${n}`, onshapeName: "Part", displayName: `1690-91-310-${n}A` })))
        .returning();
      onshape.length = 0;
      quotaAfter = 1;
      try {
        const r = await renameInOnshape(member.id, made.map((p) => p.id));
        expect(r).toMatchObject({ renamed: 1, failed: [] });
        expect(r.stopped).toMatch(/Onshape/);
        // The third part was never tried: the rest would fail the same way.
        expect(onshape.map((c) => c.method)).toEqual(["POST", "POST"]);
        const rows = await db.select({ pushedName: schema.parts.pushedName }).from(schema.parts).where(inArray(schema.parts.id, made.map((p) => p.id)));
        expect(rows.filter((x) => x.pushedName)).toHaveLength(1);
      } finally {
        quotaAfter = null;
      }
    });

    it("suggests Robot A's next letter once Robot B's copy is made, changed shape or not", async () => {
      const [made, notMade, sameShape] = await db
        .insert(schema.parts)
        .values([
          { systemId: sysB.id, onshapeName: "1690-91-311-01A", shapeSig: "old", fabFinishedAt: new Date() },
          { systemId: sysB.id, onshapeName: "1690-91-311-02A", shapeSig: "old" },
          { systemId: sysB.id, onshapeName: "1690-91-311-03A", shapeSig: "same", doneProcess1: 1, process1: "cnc" },
        ])
        .returning();
      expect(made && notMade && sameShape).toBeTruthy();
      const [a1, a2, a3] = await db
        .insert(schema.parts)
        .values([
          { systemId: sysA.id, onshapeName: "1690-91-311-01A", shapeSig: "new" },
          { systemId: sysA.id, onshapeName: "1690-91-311-02A", shapeSig: "new" },
          { systemId: sysA.id, onshapeName: "1690-91-311-03A", shapeSig: "same" },
        ])
        .returning();
      expect(await suggestLetterBumps({ systemId: sysA.id })).toBe(2);
      const [review] = await db.select().from(schema.partReviews).where(eq(schema.partReviews.partId, a1.id));
      expect(review).toMatchObject({ reason: BUMP_REASON, pending: { displayName: "1690-91-311-01B" } });
      // The same shape moves too (Harel, 2026-12-21); a part Robot B hasn't made doesn't.
      const [same] = await db.select().from(schema.partReviews).where(eq(schema.partReviews.partId, a3.id));
      expect(same?.pending).toMatchObject({ displayName: "1690-91-311-03B" });
      expect(await db.select().from(schema.partReviews).where(inArray(schema.partReviews.partId, [a2.id]))).toEqual([]);
      // Asked once: running again changes nothing.
      expect(await suggestLetterBumps({ systemId: sysA.id })).toBe(0);

      await approveReviews([a1.id], member.id);
      const [named] = await db.select().from(schema.parts).where(eq(schema.parts.id, a1.id));
      expect(named.displayName).toBe("1690-91-311-01B");
      expect(await suggestLetterBumps({ systemId: sysA.id })).toBe(0);
    });

    it("doesn't ask again after a reject, until the shape changes", async () => {
      await db.insert(schema.parts).values({ systemId: sysB.id, onshapeName: "1690-91-312-01A", shapeSig: "old", fabFinishedAt: new Date() });
      const [a] = await db.insert(schema.parts).values({ systemId: sysA.id, onshapeName: "1690-91-312-01A", shapeSig: "new" }).returning();
      expect(await suggestLetterBumps({ systemId: sysA.id })).toBe(1);
      await rejectReviews([a.id], member.id);
      const [kept] = await db.select().from(schema.parts).where(eq(schema.parts.id, a.id));
      expect([kept.displayName, kept.bumpDeclinedSig]).toEqual([null, "new"]);
      expect(await suggestLetterBumps({ systemId: sysA.id })).toBe(0);
      await db.update(schema.parts).set({ shapeSig: "newer" }).where(eq(schema.parts.id, a.id));
      expect(await suggestLetterBumps({ systemId: sysA.id })).toBe(1);
    });
  });
