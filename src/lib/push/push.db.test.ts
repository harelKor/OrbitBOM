// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
// The push service: records what would be sent; an endpoint ending in "-gone" answers 410.
const sent: { endpoint: string; payload: { title: string; body: string; url: string; tag: string; dir: string } }[] = [];
vi.mock("web-push", () => ({
  sendNotification: vi.fn(async (sub: { endpoint: string }, payload: string) => {
    if (sub.endpoint.endsWith("-gone")) throw Object.assign(new Error("Gone"), { statusCode: 410 });
    sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) });
    return { statusCode: 201, body: "", headers: {} };
  }),
}));
vi.mock("@/lib/onshape/client", () => ({ yearCalls: async () => 9_200 }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Web Push (database): set TEST_DATABASE_URL", () => {});
else
  describe("Web Push (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.PUSH_VAPID_SECRET = "test secret";
    const { db, schema } = await import("@/db");
    const { eq, inArray, like } = await import("drizzle-orm");
    const { claimKeys, notifyCommentsToCheck, notifyJob, notifyPartEvents, pushDaily } = await import("./events");
    const { sendPush } = await import("./send");
    const { parseSubscription, removeSubscription, saveSubscription } = await import("./subscriptions");
    const { applyPartChanges } = await import("@/lib/parts/apply");

    const tag = randomUUID().slice(0, 8);
    const [robot] = await db.insert(schema.robots).values({ name: `Push bot ${tag}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();
    const person = async (name: string, extra: Partial<typeof schema.members.$inferInsert>) => {
      const userId = randomUUID();
      const [m] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name, ...extra }).returning();
      return m;
    };
    const cad = await person("Cad", { team: "cad", systemId: system.id });
    const admin = await person("Admin", { isAdmin: true });
    const mentor = await person("Mentor", { isMentor: true, team: "build" });
    const build = await person("Build", { team: "build" });
    const people = [cad, admin, mentor, build];
    const endpoint = (m: { id: string }, suffix = "") => `https://push.example/${m.id}${suffix}`;
    const device = (m: { id: string }, suffix = "", lang = "en") =>
      saveSubscription(m.id, { endpoint: endpoint(m, suffix), keys: { p256dh: "BPub", auth: "auth" } }, { lang });
    for (const m of people) await device(m);
    const to = () => sent.map((s) => s.endpoint.split("/").pop()!);
    const subsOf = (m: { id: string }) => db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.memberId, m.id));
    const lendIds: string[] = [];

    beforeEach(() => {
      sent.length = 0;
    });

    afterAll(async () => {
      for (const id of lendIds) await db.delete(schema.lends).where(eq(schema.lends.id, id));
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(inArray(schema.members.id, people.map((m) => m.id)));
      await db.delete(schema.pushSent).where(like(schema.pushSent.key, "onshape:%"));
    });

    it("checks a browser's subscription before keeping it", () => {
      expect(parseSubscription({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: "BAbc_-", auth: "xyz" } })).not.toBeNull();
      expect(parseSubscription({ endpoint: "http://fcm.googleapis.com/x", keys: { p256dh: "a", auth: "b" } })).toBeNull();
      expect(parseSubscription({ endpoint: "https://x.org", keys: { p256dh: "a b", auth: "b" } })).toBeNull();
      expect(parseSubscription(null)).toBeNull();
    });

    it("tells a member their name is on a batch, and that a part of it failed QA", async () => {
      const [maker] = await db.insert(schema.members).values({ userId: randomUUID(), email: `${randomUUID()}@t.org`, name: `Maker ${tag}`, team: "build" }).returning();
      people.push(maker);
      await device(maker);
      const [batch] = await db.insert(schema.partGroups).values({ robotId: robot.id, name: "Plates 6 mm", machine: "cnc", madeBy: maker.name }).returning();
      const [part] = await db.insert(schema.parts).values({ systemId: system.id, displayName: "Side plate", classification: "inhouse", quantity: 1, process1: "CNC", designState: "Released" }).returning();
      await db.insert(schema.groupMembers).values({ groupId: batch.id, partId: part.id, keySnapshot: {} });
      await notifyJob(batch.id, admin.id);
      await notifyJob(batch.id, admin.id); // saved twice: told once
      expect(to()).toEqual([maker.id]);
      expect(sent[0].payload).toMatchObject({ title: "Work for you", body: "Plates 6 mm is yours to make", url: `/robots/${robot.id}/fab?machine=cnc` });
      sent.length = 0;
      await notifyPartEvents([{ kind: "back", partId: part.id, systemId: system.id, robotId: null, name: "Side plate" }], cad.id);
      expect(to()).toEqual([maker.id]);
      expect(sent[0].payload.body).toBe("Side plate didn't pass QA");
    });

    it("claims a key once, again only after its window", async () => {
      const k = `test:${randomUUID()}`;
      expect([...(await claimKeys([k, k], null))]).toEqual([k]);
      expect((await claimKeys([k], null)).size).toBe(0);
      expect((await claimKeys([k], 60_000)).size).toBe(0);
      // Sent longer ago than the window: news again.
      await db.update(schema.pushSent).set({ sentAt: new Date(Date.now() - 120_000) }).where(eq(schema.pushSent.key, k));
      expect((await claimKeys([k], 60_000)).size).toBe(1);
    });

    it("sends to the members whose choices include it, not the one who did it", async () => {
      const r = await sendPush({ kind: "qa", except: cad.id }, { title: "QA waiting", body: "x is ready for QA", url: "/robots/r", tag: "qa:r" });
      expect(r).toEqual({ sent: 1, gone: 0, failed: 0 });
      expect(to()).toEqual([admin.id]);
      sent.length = 0;
      // Turned off in Profile.
      await db.update(schema.members).set({ pushKinds: [] }).where(eq(schema.members.id, admin.id));
      await sendPush({ kind: "qa" }, { title: "QA waiting", body: "x", url: "/", tag: "t" });
      expect(to()).toEqual([cad.id]);
      await db.update(schema.members).set({ pushKinds: null }).where(eq(schema.members.id, admin.id));
    });

    it("writes to a Hebrew device in Hebrew and drops a gone device", async () => {
      await device(build, "-he", "he");
      await device(build, "-gone");
      await db.update(schema.members).set({ pushKinds: ["lends"] }).where(eq(schema.members.id, build.id));
      const r = await sendPush({ kind: "lends", to: [build.id] }, { title: "Lend overdue", body: "5654 was due to return our parts yesterday", url: "/inventory/lending", tag: "lend:x" });
      expect(r).toEqual({ sent: 2, gone: 1, failed: 0 });
      const he = sent.find((s) => s.endpoint.endsWith("-he"))!.payload;
      expect(he).toMatchObject({ title: "השאלה באיחור", body: "5654 היו צריכים להחזיר את החלקים שלנו אתמול", dir: "auto" });
      expect((await subsOf(build)).map((s) => s.endpoint).sort()).toEqual([endpoint(build), endpoint(build, "-he")].sort());
      await removeSubscription(build.id, endpoint(build, "-he"));
      // Someone else's device isn't theirs to remove.
      await removeSubscription(build.id, endpoint(cad));
      expect((await subsOf(build)).length).toBe(1);
      expect((await subsOf(cad)).length).toBe(1);
      await db.update(schema.members).set({ pushKinds: null }).where(eq(schema.members.id, build.id));
    });

    it("tells QA once per part and the system's members when its order arrives", async () => {
      const e = { partId: randomUUID(), systemId: system.id, robotId: null, name: "Side plate" };
      await notifyPartEvents([{ kind: "qa", ...e }], build.id);
      expect(to().sort()).toEqual([cad.id, admin.id].sort());
      expect(sent[0].payload).toMatchObject({ body: "Side plate is ready for QA", url: `/robots/${robot.id}` });
      sent.length = 0;
      await notifyPartEvents([{ kind: "qa", ...e }], build.id);
      expect(sent).toEqual([]);

      // Through a real part edit: a COTS card of the system goes In Stock from In Route.
      const [part] = await db.insert(schema.parts).values({ systemId: system.id, classification: "cots", designState: "In Route", displayName: "Push bearing", quantity: 2 }).returning();
      await applyPartChanges([part.id], { status: "In Stock" }, { memberId: build.id, via: "ui" });
      await vi.waitFor(() => expect(sent.some((s) => s.payload.body === "Push bearing arrived for Intake")).toBe(true));
      expect(sent.filter((s) => s.payload.tag === `arrived:${system.id}`).map((s) => s.endpoint.split("/").pop())).toEqual([cad.id]);
    });

    it("asks mentors to approve comments set To check", async () => {
      const [c] = await db.insert(schema.reviewComments).values({ robotId: robot.id, systemId: system.id, authorId: cad.id, body: "Fix the hole", state: "to_check", doneAt: new Date(), doneBy: cad.id }).returning();
      await notifyCommentsToCheck([c.id], cad.id);
      expect(to()).toEqual([mentor.id]);
      expect(sent[0].payload).toMatchObject({ body: "A comment on Intake is waiting for approval", url: `/robots/${robot.id}/cad-review?system=${system.id}` });
      sent.length = 0;
      await notifyCommentsToCheck([c.id], cad.id);
      expect(sent).toEqual([]);
    });

    it("tells admins of overdue lends and the Onshape year once a day's run", async () => {
      const [lend] = await db.insert(schema.lends).values({ team: `T${tag}`, lentOn: "2026-12-01", returnBy: "2026-12-10" }).returning();
      lendIds.push(lend.id);
      await db.insert(schema.lendItems).values({ lendId: lend.id, name: "Custom gear", count: 1 });
      const [back] = await db.insert(schema.lends).values({ team: `B${tag}`, lentOn: "2026-12-01", returnBy: "2026-12-10" }).returning();
      lendIds.push(back.id);
      await db.insert(schema.lendItems).values({ lendId: back.id, name: "Returned gear", count: 1, returnedAt: new Date() });

      const now = new Date("2026-12-13T06:00:00Z");
      await pushDaily(now);
      const mine = sent.filter((s) => s.payload.tag === `lend:${lend.id}`);
      expect(mine.map((s) => s.endpoint.split("/").pop())).toEqual([admin.id]);
      expect(mine[0].payload.body).toBe(`T${tag} was due to return our parts 3 days ago`);
      expect(sent.some((s) => s.payload.tag === `lend:${back.id}`)).toBe(false);
      // 9,200 of 10,000: past both lines, one notification at 90 %.
      expect(sent.filter((s) => s.payload.tag === "onshape").map((s) => s.payload.body)).toEqual(["The team has used 90% of the year's Onshape calls (800 left)"]);

      sent.length = 0;
      await pushDaily(now);
      expect(sent.filter((s) => s.payload.tag === `lend:${lend.id}` || s.payload.tag === "onshape")).toEqual([]);
    });
  });
