// Runs against a real Postgres when TEST_DATABASE_URL is set. Onshape and R2 are a fake fetch.
// The 3D model's builds: two at once, one that fails halfway, and Rebuild 3D model after parts only moved.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
// Not under test here, and small on some days of the year.
vi.mock("@/config/onshapeBudget", async (original) => ({ ...(await original<object>()), pacedDailyCap: () => 100_000, MOST_A_DAY: 100_000 }));
const url = process.env.TEST_DATABASE_URL;
vi.setConfig({ testTimeout: 30_000 }); // whole builds, slow on a busy machine

const WID = "b9abcdef0123456789abcdef";
const hex = () => randomBytes(12).toString("hex");
const at = (x: number) => [1, 0, 0, x, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

if (!url) describe.skip("3D model builds (database): set TEST_DATABASE_URL", () => {});
else
  describe("3D model builds (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.ONSHAPE_TOKEN_KEY = randomBytes(32).toString("base64");
    Object.assign(process.env, { R2_ENDPOINT: "https://r2.test", R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s", R2_BUCKET: "b" });
    const { db, schema } = await import("@/db");
    const { eq, like, or } = await import("drizzle-orm");
    const { encrypt } = await import("@/lib/crypto");
    const { adoptGroupPlan, buildRobotModel, modelSources, robotModel } = await import("./build");
    const { checkModelUpdate, commitModelUpdate, pinModelToVersion, rebuildAtLastCheck } = await import("@/lib/versions/cad");
    const { checkSystem } = await import("@/lib/versions/detect");
    const { commitDraft } = await import("@/lib/versions/commit");
    const { RateLimitError, UnreachableError } = await import("@/lib/onshape/client");
    const { shapeFingerprints } = await import("@/lib/versions/shape");

    // One document per system: its assembly holds one plate, `x` metres along, from one Part Studio.
    // Its microversion and the Part Studio's revision change only when a test says so.
    type Doc = { did: string; eid: string; studio: string; mv: string; x: Record<string, number>; rev: Record<string, string>; volume: Record<string, number> };
    const docs = new Map<string, Doc>();
    const move = (d: Doc, x: number, { shape = false } = {}) => {
      const mv = `mv${hex()}`;
      const rev = shape ? hex() : d.rev[d.mv];
      d.x[mv] = x;
      d.rev[mv] = rev;
      d.volume[rev] ??= d.volume[d.rev[d.mv]] + 1;
      d.mv = mv;
    };
    const bucket = new Set<string>();
    let calls: string[] = [];
    let answer: ((path: string) => Response | Promise<Response | null> | null) | null = null; // a test's own answer
    const refused = () => new Response("", { status: 429, headers: { "retry-after": "60" } });
    let colours = true;
    vi.stubGlobal("fetch", async (input: string | Request, init?: RequestInit) => {
      const req = new Request(input, init);
      const u = new URL(req.url);
      if (u.host === "r2.test") {
        const key = decodeURIComponent(u.pathname.replace(/^\/b\//, ""));
        if (req.method === "PUT") bucket.add(key);
        return new Response(null, { status: req.method === "HEAD" && !bucket.has(key) ? 404 : 200 });
      }
      const path = u.pathname.replace(/^\/api\/v\d+\//, "");
      calls.push(path);
      const own = await answer?.(path);
      if (own) return own;
      const json = (b: unknown) => new Response(JSON.stringify(b));
      const d = docs.get(path.match(/d\/(\w+)/)?.[1] ?? "");
      if (!d) return new Response("not found", { status: 404 });
      const mv = path.match(/\/m\/(\w+)\//)?.[1] ?? d.mv;
      if (path.endsWith("/currentmicroversion")) return json({ microversion: d.mv });
      if (path.endsWith("/versions")) return json([{ id: `v${d.did}`, name: "V1", createdAt: "2026-11-01T00:00:00Z" }]);
      if (path.endsWith("/elements")) return json([{ id: d.studio, microversionId: d.rev[mv] }]);
      if (path.endsWith("/bom")) {
        const headers = [{ id: "n", name: "Name" }, { id: "q", name: "Quantity" }];
        return json({ headers, rows: [{ itemSource: { documentId: d.did, elementId: d.studio, partId: "P1", wvmType: "w", wvmId: WID }, headerIdToValue: { n: "Plate", q: 1 } }] });
      }
      if (path.startsWith("assemblies/"))
        return json({ rootAssembly: { instances: [{ id: "i1", type: "Part", documentId: d.did, elementId: d.studio, partId: "P1", name: "Plate <1>" }], occurrences: [{ path: ["i1"], transform: at(d.x[mv]) }] } });
      if (path.includes("/massproperties")) return json({ bodies: { P1: { volume: [d.volume[d.rev[mv]]], periphery: [6], principalInertia: [1, 2, 3], hasMass: true } } });
      if (path.includes("/tessellatedfaces")) {
        const look = colours ? { appearance: { color: { red: 1, green: 2, blue: 3 }, opacity: 255 } } : {};
        const faces = [{ id: "f", facets: [{ vertices: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }] }], ...look }];
        return json([{ id: "P1", faces, ...look }]);
      }
      if (path.startsWith("parts/")) return json([{ partId: "P1", name: "Plate" }]);
      return new Response("not found", { status: 404 });
    });

    // The calls counted here are taken back at the end: the other tests share the day's.
    const counted = await db.select().from(schema.onshapeUsage);
    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "3D Tester", onshapeConnected: true }).returning();
    await db.insert(schema.onshapeTokens).values({ memberId: member.id, accessTokenEnc: encrypt("access"), refreshTokenEnc: encrypt("refresh"), expiresAt: new Date(Date.now() + 3600_000) });
    const robots: string[] = [];
    // A robot with one system per name, each in a document of its own.
    const robotWith = async (...names: string[]) => {
      const [robot] = await db.insert(schema.robots).values({ name: "3D bot", year: 2027, kind: "practice" }).returning();
      robots.push(robot.id);
      const systems = [];
      for (const name of names) {
        const [mv, rev] = [`mv${hex()}`, hex()];
        const d: Doc = { did: hex(), eid: hex(), studio: hex(), mv, x: { [mv]: 0 }, rev: { [mv]: rev }, volume: { [rev]: 1 } };
        docs.set(d.did, d);
        const [s] = await db.insert(schema.systems).values({ robotId: robot.id, name, assemblyUrl: `https://cad.onshape.com/documents/${d.did}/w/${WID}/e/${d.eid}` }).returning();
        systems.push({ id: s.id, d });
      }
      return { id: robot.id, systems };
    };
    const build = (robotId: string, kind: "final" | "bom" = "final") => buildRobotModel(robotId, member.id, Date.now() + 60_000, kind);
    const updateCad = async (systemId: string) => {
      const c = await checkModelUpdate("final", { systemId }, member.id);
      await commitModelUpdate("final", { systemId }, c.id, member.id, { makeVersion: false });
    };
    // Update BOM with its 3D views: the check, the commit and the pin.
    const updateBom = async (systemId: string) => {
      const c = await checkSystem(systemId, member.id);
      const done = await commitDraft(systemId, member.id, { draftId: c.draft!.id });
      await pinModelToVersion(systemId, done.versionId);
      return done.versionId;
    };
    // Where each plate is in a built model, by its system's name.
    const placed = async (robotId: string, kind: "final" | "bom" = "final") => {
      const m = await robotModel(robotId, undefined, kind);
      return Object.fromEntries(m!.placements.map((p) => [m!.groups[p.g!].name, p.t[3]]));
    };
    const readAt = async (robotId: string, kind: "final" | "bom") => (await modelSources(robotId, kind)).map((s) => s.wvmid);

    beforeEach(() => {
      answer = null;
      colours = true;
      calls = [];
    });
    afterAll(async () => {
      await db.delete(schema.onshapeUsage);
      if (counted.length) await db.insert(schema.onshapeUsage).values(counted);
      for (const id of robots) await db.delete(schema.robots).where(eq(schema.robots.id, id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
      await db.delete(schema.onshapeCache).where(or(...[...docs.keys(), ...robots].map((id) => like(schema.onshapeCache.key, `%${id}%`))));
      vi.unstubAllGlobals();
    });

    it("keeps both updates when two members build at once and the first is slower", async () => {
      const { id, systems: [a, b] } = await robotWith("300", "400");
      await updateCad(a.id);
      await updateCad(b.id);
      await build(id);
      move(a.d, 2, { shape: true });
      await updateCad(a.id);
      bucket.clear();
      // The first member's build is still reading 300's file when the second commits 400 and builds.
      let go = () => {};
      const reading = new Promise<void>((started) => {
        answer = (path) => {
          if (!path.includes("tessellatedfaces") || !path.includes(a.d.did)) return null;
          answer = null; // only the first build's is slow
          started();
          return new Promise((r) => (go = () => r(null)));
        };
      });
      const slow = build(id);
      await reading;
      move(b.d, 3);
      const second = updateCad(b.id).then(() => build(id));
      // Long enough for the second to finish first, were it not waiting for its turn.
      await Promise.race([second, new Promise((r) => setTimeout(r, 1500))]);
      go();
      await slow;
      expect((await second).state).toBe("done");
      expect(await placed(id)).toEqual({ "300": 2, "400": 3 });
    });

    it("lets others in while a build waits its turn, and goes on when one fails", async () => {
      const { id, systems: [a] } = await robotWith("300");
      answer = (path) => (path.startsWith("assemblies/") ? new Response("", { status: 500 }) : null);
      const failed = build(id);
      const next = failed.catch(() => (answer = null)).then(() => build(id));
      await expect(failed).rejects.toThrow("500");
      expect((await next).state).toBe("done");
      const plan = { rev: "", jobs: [], placements: [], names: {} };
      await Promise.all([build(id), adoptGroupPlan(id, "final", { systemId: a.id }, plan), build(id)]);
    });

    it("keeps the systems that were read when another one fails", async () => {
      const { id, systems: [a, b] } = await robotWith("300", "400");
      answer = (path) => (path.startsWith(`assemblies/d/${b.d.did}`) ? new Response("", { status: 500 }) : null);
      await expect(build(id)).rejects.toThrow("500");
      answer = null;
      calls = [];
      expect((await build(id)).state).toBe("done");
      expect(calls.filter((c) => c.startsWith("assemblies/")).map((c) => c.includes(a.d.did))).toEqual([false]);
    });

    it("doesn't keep a file without its colours because Onshape gave no answer", async () => {
      const { id } = await robotWith("300");
      colours = false;
      const before = bucket.size;
      answer = (path) => (path.startsWith("parts/") ? refused() : null);
      await expect(build(id)).rejects.toBeInstanceOf(RateLimitError);
      expect(bucket.size).toBe(before);
      answer = null;
      expect((await build(id)).state).toBe("done");
      expect(bucket.size).toBe(before + 1);
    });

    it("stops a check when Onshape doesn't answer about the shapes, instead of finding nothing", async () => {
      const { systems: [a] } = await robotWith("300");
      await updateBom(a.id);
      const seen = a.d.mv;
      move(a.d, 0, { shape: true });
      answer = (path) => (path.includes("/massproperties") ? refused() : null);
      await expect(checkSystem(a.id, member.id)).rejects.toBeInstanceOf(RateLimitError);
      const [s] = await db.select().from(schema.systems).where(eq(schema.systems.id, a.id));
      expect(s.docMicroversions[a.d.did]).toBe(seen);
      answer = null;
      expect((await checkSystem(a.id, member.id)).draft?.changes.map((c) => [c.name, c.geometry])).toEqual([["Plate", true]]);
    });

    it("skips one Part Studio that times out at a version, but never one in a workspace", async () => {
      const [did, v1, slow, good] = [hex(), hex(), hex(), hex()];
      const client = {
        json: async (path: string) => {
          if (path.includes(slow)) throw new UnreachableError();
          if (path.includes("/massproperties")) return { bodies: { P1: { volume: [1], periphery: [6], principalInertia: [1, 2, 3], hasMass: true } } };
          return [slow, good].map((id) => ({ id, microversionId: hex() }));
        },
      } as unknown as Parameters<typeof shapeFingerprints>[0];
      const studios = (wvm: string) => new Map([slow, good].map((eid) => [`d/${did}/${wvm}/${v1}/e/${eid}`, ["P1"]]));
      expect(Object.keys(await shapeFingerprints(client, studios("v")))).toEqual([`${did}|${good}|P1`]);
      await expect(shapeFingerprints(client, studios("w"))).rejects.toBeInstanceOf(UnreachableError);
    });

    describe("Rebuild 3D model, with the BOM up to date", () => {
      it("draws a part where it was moved to, in the BOM's and the CAD page's model", async () => {
        const { id, systems: [a] } = await robotWith("300");
        const version = await updateBom(a.id);
        const first = a.d.mv;
        await build(id);
        await build(id, "bom");
        move(a.d, 5);
        expect((await checkSystem(a.id, member.id)).draft).toBeNull();
        // The check alone moves nothing: the files the shop uses are still this version's.
        expect(await readAt(id, "bom")).toEqual([first]);
        expect(await rebuildAtLastCheck(a.id)).toBe(id);
        await build(id);
        await build(id, "bom");
        expect([await placed(id), await placed(id, "bom")]).toEqual([{ "300": 5 }, { "300": 5 }]);
        // The version is still the one it was, and so is the CAD page's place in the tree.
        const [v] = await db.select().from(schema.systemVersions).where(eq(schema.systemVersions.id, version));
        expect(v.onshapeRef).toMatchObject({ mv: first, model: { wvm: "m", wvmid: a.d.mv } });
        const [s] = await db.select().from(schema.systems).where(eq(schema.systems.id, a.id));
        expect(s.modelRef).toEqual({ wvm: "m", wvmid: first });
        // The next version starts from its own state again.
        move(a.d, 6, { shape: true });
        await updateBom(a.id);
        expect(await readAt(id, "bom")).toEqual([a.d.mv]);
      });

      it("leaves the CAD page where Update CAD put it", async () => {
        const { id, systems: [a] } = await robotWith("300");
        await updateBom(a.id);
        move(a.d, 5);
        await checkSystem(a.id, member.id); // up to date, before the CAD update
        const checked = a.d.mv;
        move(a.d, 7);
        await updateCad(a.id);
        const cad = a.d.mv;
        await rebuildAtLastCheck(a.id);
        expect([await readAt(id, "final"), await readAt(id, "bom")]).toEqual([[cad], [checked]]);
      });

      it("changes nothing while an update waits for its commit, or on an older version", async () => {
        const { id, systems: [a] } = await robotWith("300");
        const v1 = await updateBom(a.id);
        const first = a.d.mv;
        move(a.d, 5);
        await checkSystem(a.id, member.id);
        move(a.d, 5, { shape: true });
        const { draft } = await checkSystem(a.id, member.id);
        await rebuildAtLastCheck(a.id);
        expect(await readAt(id, "bom")).toEqual([first]);
        await commitDraft(a.id, member.id, { draftId: draft!.id });
        await db.update(schema.systems).set({ currentVersionId: v1 }).where(eq(schema.systems.id, a.id));
        await rebuildAtLastCheck(a.id);
        expect(await readAt(id, "bom")).toEqual([first]);
      });
    });
  });
