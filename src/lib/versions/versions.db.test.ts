// Runs against a real Postgres when TEST_DATABASE_URL is set. Onshape is replaced by a fake fetch.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

const DID = "2123456789abcdef01234567";
const WID = "a9abcdef0123456789abcdef";
const EID = "bedcba9876543210fedcba98";
const CAD = "3123456789abcdef01234567"; // the CAD document the Manufacture assembly inserts

if (!url) describe.skip("system versions (database): set TEST_DATABASE_URL", () => {});
else
  describe("system versions (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.ONSHAPE_TOKEN_KEY = randomBytes(32).toString("base64");
    const { db, schema } = await import("@/db");
    const { and, eq } = await import("drizzle-orm");
    const { encrypt } = await import("@/lib/crypto");
    const { checkSystem, SAME_SHAPE } = await import("./detect");
    const { commitDraft, VersionError } = await import("./commit");
    const { loadVersionTags } = await import("./tags");
    const { listVersions, revertSystem, updatePartToLatest } = await import("./history");
    const { listSystemSync } = await import("./sync");
    const { fabChanged } = await import("./release");
    const { updateFab } = await import("./fabUpdate");
    const { listFabUpdateNotices, dismissFabUpdateNotice } = await import("./fabUpdates");
    const { releaseBomVersion } = await import("./onshapeName");
    const { listPartVersions } = await import("./history");
    const { applyPartChanges } = await import("@/lib/parts/apply");

    const headers = [
      { id: "n", name: "Name" },
      { id: "q", name: "Quantity" },
    ];
    let source = { wvmType: "v", wvmId: "v1" };
    // Each BOM row: partId → [name, quantity]. Shapes: version → partId → volume.
    let bomParts: Record<string, [string, number]> = { A: ["Part A", 2], B: ["Part B", 4] };
    const shapes: Record<string, Record<string, number>> = { v1: { A: 1, B: 2 }, v2: { A: 1.5, B: 2 }, v3: { A9: 1.5, B9: 2 }, v4: { A9: 1.7, B9: 2 }, v5: { A9: 1.7, B9: 2 } };
    let microversion = "mv1";
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push(`${method} ${input}`);
      const path = input.split("?")[0];
      let body: unknown;
      if (method === "POST" && /\/documents\/d\/\w+\/versions$/.test(path)) {
        const sent = JSON.parse(String(init!.body)) as { documentId: string; name: string };
        body = { id: `rel${sent.documentId.slice(0, 1)}`, name: sent.name, createdAt: new Date().toISOString() };
      } else if (/\/documents\/d\/\w+\/versions$/.test(path)) body = [{ id: "v5", name: "V5", createdAt: "2026-11-01T00:00:00Z" }];
      else if (/\/documents\/\w+$/.test(path)) body = { defaultWorkspace: { id: "cadw" } };
      else if (input.includes("/elements")) body = [{ id: "studio", microversionId: `e${input.match(/\/v\/(v\d)\//)?.[1] ?? "w"}` }];
      else if (input.includes("currentmicroversion")) body = { microversion };
      else if (input.includes("/massproperties")) {
        const version = input.match(/\/v\/(v\d)\//)![1];
        const wanted = [...input.matchAll(/partId=(\w+)/g)].map((m) => m[1]);
        body = { bodies: Object.fromEntries(wanted.map((id) => [id, { volume: [shapes[version][id]], periphery: [6], principalInertia: [1, 2, 3], hasMass: true }])) };
      } else if (input.includes("/versions/")) body = { name: input.match(/versions\/(v\d)/)![1].toUpperCase(), microversion: "cadmv" };
      else
        body = {
          headers,
          rows: Object.entries(bomParts).map(([partId, [n, q]]) => ({
            itemSource: { documentId: CAD, elementId: "studio", partId, ...source },
            headerIdToValue: { n, q },
          })),
        };
      return new Response(JSON.stringify(body), { status: 200 });
    });

    // Answers kept under a Part Studio's revision from an earlier run would skip the calls counted here.
    const { sql: raw } = await import("drizzle-orm");
    await db.delete(schema.onshapeCache).where(raw`key like ${`%${DID}%`} or key like ${`%${CAD}%`}`);
    const userId = randomUUID();
    const [member] = await db
      .insert(schema.members)
      .values({ userId, email: `${userId}@t.org`, name: "Version Tester", onshapeConnected: true })
      .returning();
    await db.insert(schema.onshapeTokens).values({
      memberId: member.id,
      accessTokenEnc: encrypt("access"),
      refreshTokenEnc: encrypt("refresh"),
      expiresAt: new Date(Date.now() + 3600_000),
    });
    const [robot] = await db.insert(schema.robots).values({ name: "Version bot", year: 2027, kind: "practice" }).returning();
    const [system] = await db
      .insert(schema.systems)
      .values({ robotId: robot.id, name: "Arm", assemblyUrl: `https://cad.onshape.com/documents/${DID}/w/${WID}/e/${EID}` })
      .returning();
    // Parts synced before versioning existed.
    const synced = { systemId: system.id, sourceDid: CAD, sourceWvm: "v", sourceWid: "v1", sourceEid: "studio" };
    await db.insert(schema.parts).values([
      { ...synced, onshapePartId: "A", onshapeName: "Part A", quantity: 2, designState: "Gcoded" },
      { ...synced, onshapePartId: "B", onshapeName: "Part B", quantity: 4 },
    ]);

    const live = async () =>
      (await db.select().from(schema.parts).where(eq(schema.parts.systemId, system.id))).sort((a, b) =>
        (a.onshapeName ?? "").localeCompare(b.onshapeName ?? ""),
      );
    const versions = () => db.select().from(schema.systemVersions).where(eq(schema.systemVersions.systemId, system.id));

    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    it("finds a changed shape and a changed property without touching the BOM", async () => {
      source = { wvmType: "v", wvmId: "v2" };
      bomParts = { A: ["Part A", 2], B: ["Part B", 6] };
      calls.length = 0;
      const r = await checkSystem(system.id, member.id);
      // The new version's shapes, and the old version's for parts with none stored yet.
      expect(calls.filter((c) => c.includes("massproperties"))).toHaveLength(2);
      expect(r.draft?.onshape).toBe("V2");
      expect(r.draft?.changes.map((c) => [c.name, c.change, c.geometry, Object.keys(c.fields)])).toEqual([
        ["Part A", "modified", true, []],
        ["Part B", "modified", false, ["quantity"]],
      ]);
      const [a, b] = await live();
      expect([a.sourceWid, b.quantity]).toEqual(["v1", 4]);
    });

    it("keeps the draft (and its time) when a check finds the same list", async () => {
      const [before] = await versions();
      const r = await checkSystem(system.id, member.id);
      expect(r.draft?.id).toBe(before.id);
      expect(r.draft?.detectedAt.toISOString()).toBe(before.detectedAt.toISOString());
    });

    it("won't commit a list the member didn't see", async () => {
      const [draft] = await versions();
      await expect(commitDraft(system.id, member.id, { draftId: draft.id, seen: new Date(0).toISOString() })).rejects.toBeInstanceOf(VersionError);
    });

    it("commits the draft as version 1 over a baseline", async () => {
      const [draft] = await versions();
      const c = await commitDraft(system.id, member.id, { draftId: draft.id, seen: draft.detectedAt.toISOString(), name: "Shorter arm" });
      expect([c.seq, c.label]).toEqual([1, "V2"]);

      const all = (await versions()).sort((x, y) => x.seq! - y.seq!);
      expect(all.map((v) => [v.seq, v.state, v.name])).toEqual([
        [0, "committed", "Baseline"],
        [1, "committed", "Shorter arm"],
      ]);
      const [a, b] = await live();
      expect(a).toMatchObject({ sourceWid: "v2", designState: "Gcoded" });
      expect(a.shapeSig).toMatch(/^1\.50000,/);
      expect(b.quantity).toBe(6);

      const rows = await db.select().from(schema.partVersions).where(eq(schema.partVersions.versionId, draft.id));
      expect(rows).toHaveLength(2);
      expect(rows.find((r) => r.partId === a.id)?.id).toBe(a.versionRowId);
      const history = await db.select().from(schema.partHistory).where(eq(schema.partHistory.batchId, draft.id));
      expect(history.map((h) => [h.field, h.newValue])).toEqual([["quantity", 6]]);
      const [s] = await db.select().from(schema.systems).where(eq(schema.systems.id, system.id));
      expect(s.currentVersionId).toBe(draft.id);
    });

    // Taken at once, as a version of its own (Harel, 2026-11-18), so the tree knows where the BOM is.
    it("takes the same shapes under new partIds in a newer version as a version of its own", async () => {
      const before = await live();
      source = { wvmType: "v", wvmId: "v3" };
      bomParts = { B9: ["Part B", 6], A9: ["Part A", 2] };
      microversion = "mv2";
      const r = await checkSystem(system.id, member.id, { force: false });
      expect(r.draft).toBeNull();
      const after = await live();
      expect(after.map((p) => [p.id, p.onshapePartId, p.sourceWid])).toEqual([
        [before[0].id, "A9", "v3"],
        [before[1].id, "B9", "v3"],
      ]);
      const drafts = await db
        .select()
        .from(schema.systemVersions)
        .where(and(eq(schema.systemVersions.systemId, system.id), eq(schema.systemVersions.state, "draft")));
      expect(drafts).toHaveLength(0);
      const made = (await versions()).find((v) => v.seq === 2)!;
      expect([made.state, made.name, made.changes.map((c) => c.note)]).toEqual(["committed", SAME_SHAPE, [SAME_SHAPE, SAME_SHAPE]]);
      const [s] = await db.select().from(schema.systems).where(eq(schema.systems.id, system.id));
      expect(s.currentVersionId).toBe(made.id);
    });

    it("commits one part alone and leaves the rest Outdated until committed", async () => {
      source = { wvmType: "v", wvmId: "v4" };
      bomParts = { A9: ["Part A", 2], B9: ["Part B", 7] };
      microversion = "mv3";
      const { draft } = await checkSystem(system.id, member.id);
      const [a, b] = await live();
      const keyOf = (id: string) => draft!.changes.find((c) => c.partId === id)!.key;

      const one = await commitDraft(system.id, member.id, { draftId: draft!.id, only: keyOf(a.id), name: "Arm plate" });
      expect(one.seq).toBe(3);
      const [a2, b2] = await live();
      expect([a2.shapeSig?.slice(0, 7), b2.quantity]).toEqual(["1.70000", 6]);
      let tags = await loadVersionTags(system.id);
      expect(tags.parts[a.id]).toMatchObject({ seq: 3, name: "Arm plate" });
      expect(Object.keys(tags.outdated)).toEqual([b.id]);
      expect(tags.outdated[b.id].missed).toMatchObject({ seq: 3 });

      await commitDraft(system.id, member.id, { draftId: draft!.id, only: tags.outdated[b.id].key });
      expect((await live())[1].quantity).toBe(7);
      tags = await loadVersionTags(system.id);
      expect(tags.outdated).toEqual({});
      expect(tags.draft).toBeNull();
      expect(tags.parts[b.id]).toMatchObject({ seq: 3 });
      const v2 = (await versions()).find((v) => v.seq === 3)!;
      expect(v2.changes.map((c) => c.name)).toEqual(["Part A", "Part B"]);
    });

    it("reverts to an older version, holds the parts there and brings them back one at a time", async () => {
      const list = await listVersions(system.id);
      expect(list.versions.map((v) => [v.seq, v.label])).toEqual([
        [3, "V4"],
        [2, "V3"],
        [1, "V2"],
        [0, "V1"],
      ]);
      const v1 = list.versions[2];
      const r = await revertSystem(system.id, v1.id, member.id);
      expect(r).toEqual({ label: "V2", moved: 2 });
      const [a, b] = await live();
      expect([a.shapeSig?.slice(0, 7), a.sourceWid, b.quantity, a.designState]).toEqual(["1.50000", "v2", 6, "Gcoded"]);

      const after = await listVersions(system.id);
      expect([after.currentId, after.latestId]).toEqual([v1.id, list.versions[0].id]);
      expect((await listSystemSync()).get(system.id)).toEqual({ outdated: "reverted", waiting: 0 });
      let tags = await loadVersionTags(system.id);
      expect(Object.keys(tags.outdated).sort()).toEqual([a.id, b.id].sort());
      expect(tags.outdated[a.id].missed).toMatchObject({ seq: 3 });
      expect([tags.current?.label, tags.latest?.label]).toEqual(["V2", "V4"]);

      // Onshape still has the newest state: a check doesn't list the held parts as changes.
      microversion = "mv4";
      const check = await checkSystem(system.id, member.id);
      expect(check.draft).toBeNull();
      expect((await live())[1].quantity).toBe(6);

      await updatePartToLatest(system.id, b.id, member.id);
      expect((await live())[1].quantity).toBe(7);
      expect((await listVersions(system.id)).currentId).toBe(v1.id);
      await updatePartToLatest(system.id, a.id, member.id);
      expect((await live())[0].shapeSig?.slice(0, 7)).toBe("1.70000");
      expect((await listVersions(system.id)).currentId).toBe(list.versions[0].id);
      tags = await loadVersionTags(system.id);
      expect(tags.outdated).toEqual({});
      expect([tags.current?.label, tags.latest]).toEqual(["V4", null]);
      expect((await listSystemSync()).get(system.id)).toEqual({ outdated: null, waiting: 0 });

      // Back to the baseline: its shapes were stored at the first commit, so both parts are held.
      await revertSystem(system.id, list.versions[3].id, member.id);
      tags = await loadVersionTags(system.id);
      expect(Object.keys(tags.outdated).sort()).toEqual([a.id, b.id].sort());
      await revertSystem(system.id, list.versions[0].id, member.id);
      tags = await loadVersionTags(system.id);
      expect([Object.keys(tags.outdated), tags.latest]).toEqual([[], null]);
      await expect(updatePartToLatest(system.id, a.id, member.id)).rejects.toBeInstanceOf(VersionError);
    });

    it("locks a released part's version for To Fab and tags it Changed after a newer commit", async () => {
      await db.delete(schema.onshapeCache).where(eq(schema.onshapeCache.key, "version-name:v5"));
      const [, b] = await live();
      await applyPartChanges([b.id], { status: "Released" }, { memberId: member.id, via: "mcp" });
      let [, locked] = await live();
      expect(locked.releasedSnapshot).toMatchObject({ quantity: 7, versionLabel: "V4", status: "Released", onshapePartId: "B9" });
      expect(locked.releasedRowId).toBe(locked.versionRowId);
      expect(fabChanged(locked)).toBe(false);

      source = { wvmType: "v", wvmId: "v5" };
      bomParts = { A9: ["Part A", 2], B9: ["Part B", 9] };
      microversion = "mv5";
      const { draft } = await checkSystem(system.id, member.id);
      const c = await commitDraft(system.id, member.id, { draftId: draft!.id, seen: draft!.detectedAt.toISOString(), name: "Final B" });
      [, locked] = await live();
      expect([locked.quantity, locked.releasedSnapshot?.quantity, fabChanged(locked)]).toEqual([9, 7, true]);

      // Update BOM's Onshape version: "V6 BOM release" in the Manufacture document at the state the
      // check read, and in the CAD document at the state it inserts; the site calls it "V6".
      calls.length = 0;
      const named = await releaseBomVersion(system.id, c.versionId, "Final B", member);
      expect(named).toEqual({ label: "V6", note: undefined });
      const posts = calls.filter((x) => x.startsWith("POST"));
      expect(posts.map((x) => x.split(" ")[1].replace(/^https:\/\/[^/]+\/api\/v10\//, ""))).toEqual([`documents/d/${DID}/versions`, `documents/d/${CAD}/versions`]);
      const [row] = await db.select().from(schema.systemVersions).where(eq(schema.systemVersions.id, c.versionId));
      expect(row.onshapeRef?.vid).toBe("rel3");
      expect(row.onshapeRef?.sources?.[CAD]).toMatchObject({ versionId: "rel3", name: "V6 BOM release", main: true });

      const history = await listPartVersions(b.id);
      expect(history.entries.map((e) => [e.label, e.released, e.current])).toEqual([
        ["V6", [], true],
        ["V4", ["Released"], false],
        ["V3", [], false],
        ["V2", [], false],
        ["V1", [], false],
      ]);

      // Releasing isn't announced on Shop Fab; an update from the BOM is, to everyone but its maker.
      const otherId = randomUUID();
      const [other] = await db.insert(schema.members).values({ userId: otherId, email: `${otherId}@t.org`, name: "Shop Member" }).returning();
      expect(await listFabUpdateNotices(robot.id, other.id)).toEqual([]);

      await updateFab(b.id, member.id);
      [, locked] = await live();
      expect([locked.releasedSnapshot?.quantity, locked.releasedSnapshot?.versionLabel, fabChanged(locked)]).toEqual([9, "V6", false]);

      const notices = await listFabUpdateNotices(robot.id, other.id);
      expect(notices.map((n) => [n.partId, n.by])).toEqual([[b.id, "Version Tester"]]);
      expect(await listFabUpdateNotices(robot.id, member.id)).toEqual([]);
      // Closed for this member only.
      await dismissFabUpdateNotice(notices[0].id, other.id);
      await dismissFabUpdateNotice(notices[0].id, other.id);
      expect(await listFabUpdateNotices(robot.id, other.id)).toEqual([]);
      const [kept] = await db.select({ dismissedBy: schema.partReleases.dismissedBy }).from(schema.partReleases).where(eq(schema.partReleases.id, notices[0].id));
      expect(kept.dismissedBy).toEqual([other.id]);

      // An update pressed on Shop Fab itself replaces it with nothing to announce.
      const [third] = await db.insert(schema.members).values({ userId: randomUUID(), email: `${randomUUID()}@t.org`, name: "Third" }).returning();
      expect(await listFabUpdateNotices(robot.id, third.id)).toHaveLength(1);
      await updateFab(b.id, other.id, { via: "shop_fab" });
      expect(await listFabUpdateNotices(robot.id, third.id)).toEqual([]);
    });
  });
