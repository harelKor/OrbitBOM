// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { YEARLY_CALLS } from "@/config/onshapeBudget";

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
vi.mock("@/lib/onshape/client", () => ({ yearCalls: async () => YEARLY_CALLS * 0.92 }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Web Push (database): set TEST_DATABASE_URL", () => {});
else
  describe("Web Push (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.PUSH_VAPID_SECRET = "test secret";
    const { db, schema } = await import("@/db");
    const { eq, inArray, like } = await import("drizzle-orm");
    const { claimKeys, notifyBatchesGiven, notifyCommentsToCheck, notifyFabChanged, notifyJoinRequest, notifyPartEvents, pushDaily, pushEvening } = await import("./events");
    const { sendPush } = await import("./send");
    const { MAX_DEVICES, isPushService, parseSubscription, removeSubscription, saveSubscription } = await import("./subscriptions");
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
    const endpoint = (m: { id: string }, suffix = "") => `https://fcm.googleapis.com/fcm/send/${m.id}${suffix}`;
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
      await db.delete(schema.pushSent).where(eq(schema.pushSent.key, "late:2026-12-13"));
    });

    it("checks a browser's subscription before keeping it", () => {
      expect(parseSubscription({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: "BAbc_-", auth: "xyz" } })).not.toBeNull();
      expect(parseSubscription({ endpoint: "http://fcm.googleapis.com/x", keys: { p256dh: "a", auth: "b" } })).toBeNull();
      expect(parseSubscription({ endpoint: "https://x.org", keys: { p256dh: "a b", auth: "b" } })).toBeNull();
      expect(parseSubscription(null)).toBeNull();
      // Only the browsers' own push services.
      for (const ok of ["https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://wns2-par02p.notify.windows.com/w/?token=x", "https://jmt17.google.com/fcm/send/x"]) expect(isPushService(ok), ok).toBe(true);
      for (const no of ["https://example.org/x", "https://127.0.0.1/x", "https://fcm.googleapis.com:8443/x", "https://fcm.googleapis.com.example.org/x", "https://evilpush.apple.com/x", "https://fcm.googleapis.com@example.org/x"]) expect(isPushService(no), no).toBe(false);
    });

    it("keeps a member's newest devices only", async () => {
      const many = await person("Many", { team: "build" });
      people.push(many);
      for (let i = 0; i < MAX_DEVICES + 2; i++) await device(many, `-${i}`);
      const kept = (await subsOf(many)).map((s) => s.endpoint);
      expect(kept).toHaveLength(MAX_DEVICES);
      expect(kept).toContain(endpoint(many, `-${MAX_DEVICES + 1}`));
      expect(kept).not.toContain(endpoint(many, "-0"));
      // Not one of the members the next tests count.
      await db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.memberId, many.id));
    });

    it("sends nothing to an address that isn't a push service", async () => {
      await db.insert(schema.pushSubscriptions).values({ memberId: mentor.id, endpoint: `https://example.org/${mentor.id}`, p256dh: "BPub", auth: "auth" });
      expect(await sendPush({ member: mentor.id }, { title: "t", body: "b", url: "/", tag: "t" })).toEqual({ sent: 1, gone: 0, failed: 1 });
      await db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.endpoint, `https://example.org/${mentor.id}`));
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
      await db.update(schema.members).set({ pushChoices: { qa: false } }).where(eq(schema.members.id, admin.id));
      await sendPush({ kind: "qa" }, { title: "QA waiting", body: "x", url: "/", tag: "t" });
      expect(to()).toEqual([cad.id]);
      await db.update(schema.members).set({ pushChoices: null }).where(eq(schema.members.id, admin.id));
    });

    it("writes to a Hebrew device in Hebrew and drops a gone device", async () => {
      await device(build, "-he", "he");
      await device(build, "-gone");
      await db.update(schema.members).set({ pushChoices: { lends: true } }).where(eq(schema.members.id, build.id));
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
      await db.update(schema.members).set({ pushChoices: null }).where(eq(schema.members.id, build.id));
    });

    it("tells QA once per part and the system's members when its order arrives", async () => {
      const e = { partId: randomUUID(), systemId: system.id, robotId: null, name: "Side plate" };
      await notifyPartEvents([{ kind: "qa", ...e }], build.id);
      expect(to()).toEqual([cad.id]); // its own system's, not every QA member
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

    it("tells each system's own CAD about its QA, everyone when it reaches nobody (Harel, 2026-12-29)", async () => {
      const [shooter, empty] = await db.insert(schema.systems).values([{ robotId: robot.id, name: "Shooter" }, { robotId: robot.id, name: "Climber" }]).returning();
      const cad2 = await person("Cad Two", { team: "cad", systemId: shooter.id });
      people.push(cad2);
      await device(cad2);
      const e = (systemId: string | null, name: string) => ({ kind: "qa" as const, partId: randomUUID(), systemId, robotId: robot.id, name });
      await notifyPartEvents([e(system.id, "Intake plate"), e(shooter.id, "Hood")], build.id);
      expect(sent.map((s) => [s.endpoint.split("/").pop(), s.payload.body]).sort()).toEqual([[cad.id, "Intake plate is ready for QA"], [cad2.id, "Hood is ready for QA"]].sort());
      sent.length = 0;
      await notifyPartEvents([e(empty.id, "Hook"), e(null, "Loose plate")], build.id);
      expect(to().sort()).toEqual([admin.id, cad.id, cad2.id].sort());
      expect(sent[0].payload.body).toBe("2 parts are ready for QA");
      sent.length = 0;
      // The only one on it moved it there: someone else checks it.
      await notifyPartEvents([e(shooter.id, "Wheel")], cad2.id);
      expect(to().sort()).toEqual([admin.id, cad.id].sort());
      sent.length = 0;
      // Turned off in Profile, or no phone: it still has to be checked.
      await db.update(schema.members).set({ pushChoices: { qa: false } }).where(eq(schema.members.id, cad2.id));
      await notifyPartEvents([e(shooter.id, "Belt guard")], build.id);
      expect(to().sort()).toEqual([admin.id, cad.id].sort());
      await db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.memberId, cad2.id));
    });

    it("tells the maker when their part fails QA, and why (Harel, 2026-12-29)", async () => {
      const { submitQa } = await import("@/lib/qa/qa");
      const maker = await person(`Maker ${tag}`, { team: "build" });
      people.push(maker);
      await device(maker);
      const [part] = await db.insert(schema.parts).values({ systemId: system.id, classification: "inhouse", displayName: "Push plate", quantity: 8, process1: "cnc", designState: "Ready for QA" }).returning();
      const [batch] = await db.insert(schema.partGroups).values({ robotId: robot.id, name: `CNC ${tag}`, machine: "cnc", madeBy: maker.name }).returning();
      await db.insert(schema.groupMembers).values({ groupId: batch.id, partId: part.id, keySnapshot: {} });
      expect(await submitQa(part.id, {}, "Reproduction", "hole too small", cad.id, 2)).toHaveProperty("batchId");
      await vi.waitFor(() => expect(to()).toEqual([maker.id]));
      expect(sent[0].payload).toMatchObject({ body: "Push plate: 2 of 8 failed: hole too small", url: `/robots/${robot.id}/systems/${system.id}#part-${part.id}` });
    });

    it("tells the maker when a part in their batch changed in CAD, once per shape", async () => {
      const maker = await person(`Cutter ${tag}`, { team: "build" });
      people.push(maker);
      await device(maker);
      const snap = { name: "Push gusset", quantity: 2, material: null, thumbnailRev: null, shapeSig: "old", studio: null, onshapePartId: null, flatPartId: null, versionLabel: "V1", versionName: null, status: "Released", at: new Date().toISOString() };
      const [part] = await db.insert(schema.parts).values({ systemId: system.id, classification: "inhouse", displayName: "Push gusset", quantity: 2, process1: "cnc", designState: "Released", releasedSnapshot: snap, shapeSig: "new" }).returning();
      const [same] = await db.insert(schema.parts).values({ systemId: system.id, classification: "inhouse", displayName: "Push spacer", quantity: 2, process1: "cnc", designState: "Released", releasedSnapshot: { ...snap, shapeSig: "s" }, shapeSig: "s" }).returning();
      const [batch] = await db.insert(schema.partGroups).values({ robotId: robot.id, name: `Gussets ${tag}`, machine: "cnc", madeBy: maker.name }).returning();
      await db.insert(schema.groupMembers).values([{ groupId: batch.id, partId: part.id, keySnapshot: {} }, { groupId: batch.id, partId: same.id, keySnapshot: {} }]);
      await notifyFabChanged([part.id, same.id], cad.id);
      expect(to()).toEqual([maker.id]);
      expect(sent[0].payload).toMatchObject({ body: "Push gusset changed in CAD. Check it before you go on", url: `/robots/${robot.id}/fab?mine=1` });
      sent.length = 0;
      await notifyFabChanged([part.id], cad.id);
      expect(sent).toEqual([]);
    });

    it("tells a member once of a batch someone else gave them (Harel, 2026-12-31)", async () => {
      const lead = await person(`Lead ${tag}`, { team: "build" });
      const given = await person(`Given ${tag}`, { team: "build" });
      people.push(lead, given);
      await device(lead);
      await device(given);
      const row = { systemId: system.id, classification: "inhouse" as const, quantity: 2, process1: "laser", material: "3mm 6061-T6" };
      const [a, b, made] = await db.insert(schema.parts).values([{ ...row, displayName: "Given A", designState: "Released" }, { ...row, displayName: "Given B", designState: "Released" }, { ...row, displayName: "Given made", designState: "In Stock" }]).returning();
      const groups = await db.insert(schema.partGroups).values(["one", "two", "finished"].map((n) => ({ robotId: robot.id, name: `Given ${n} ${tag}`, machine: "laser", madeBy: given.name }))).returning();
      await db.insert(schema.groupMembers).values([a, b, made].map((p, i) => ({ groupId: groups[i].id, partId: p.id, keySnapshot: {} })));
      // Their own pick, and a batch that is made already, tell nobody.
      await notifyBatchesGiven([groups[0].id], given.id);
      await notifyBatchesGiven([groups[2].id], lead.id);
      expect(sent).toEqual([]);
      await notifyBatchesGiven([groups[0].id], lead.id);
      expect(to()).toEqual([given.id]);
      expect(sent[0].payload).toMatchObject({ title: "You got a batch", body: "1 part for the laser", url: `/robots/${robot.id}/fab?batch=${groups[0].id}` });
      sent.length = 0;
      // The first one again, with a new one: only the new one.
      await notifyBatchesGiven([groups[0].id, groups[1].id], lead.id);
      expect(sent.map((s) => s.payload.url)).toEqual([`/robots/${robot.id}/fab?batch=${groups[1].id}`]);
    });

    it("tells each member in the evening what waits for their machines, once (Harel, 2026-12-31)", async () => {
      const lathe = await person(`Lathe ${tag}`, { team: "build", machines: ["lathe"] });
      const idle = await person(`Mill ${tag}`, { team: "build", machines: ["manual-mill"] });
      people.push(lathe, idle);
      await device(lathe);
      await device(idle);
      // Its own project: with one marked for the Build Team, only that one is open to them.
      const [bot] = await db.insert(schema.robots).values({ name: `Evening bot ${tag}`, year: 2027, buildTeam: true }).returning();
      const [sys] = await db.insert(schema.systems).values({ robotId: bot.id, name: "Arm" }).returning();
      try {
        const row = { systemId: sys.id, classification: "inhouse" as const, quantity: 1, process1: "lathe", material: "Hex", designState: "Released" };
        const [, , taken] = await db.insert(schema.parts).values(["Shaft A", "Shaft B", "Shaft taken"].map((displayName) => ({ ...row, displayName }))).returning();
        const [batch] = await db.insert(schema.partGroups).values({ robotId: bot.id, name: `Lathe ${tag}`, machine: "lathe", madeBy: "Someone" }).returning();
        await db.insert(schema.groupMembers).values({ groupId: batch.id, partId: taken.id, keySnapshot: {} });
        const now = new Date("2027-01-12T17:00:00Z");
        await pushEvening(now);
        const mine = () => sent.filter((s) => [lathe.id, idle.id].includes(s.endpoint.split("/").pop()!));
        expect(mine().map((s) => [s.endpoint.split("/").pop(), s.payload.body, s.payload.url])).toEqual([[lathe.id, "2 parts for the lathe", `/robots/${bot.id}/fab?mine=1`]]);
        sent.length = 0;
        await pushEvening(now);
        expect(mine()).toEqual([]);
        await pushEvening(new Date("2027-01-13T17:00:00Z"));
        expect(mine()).toHaveLength(1);
      } finally {
        await db.delete(schema.robots).where(eq(schema.robots.id, bot.id));
      }
    });

    it("tells whoever orders that bought parts were released, in one notification", async () => {
      const e = (name: string) => ({ kind: "order" as const, partId: randomUUID(), systemId: system.id, robotId: null, name });
      const parts = [e("Push bearing A"), e("Push bearing B")];
      await notifyPartEvents(parts, cad.id);
      expect(to()).toEqual([admin.id]);
      expect(sent[0].payload).toMatchObject({ body: "2 parts were released to order", url: "/cots/released", tag: "order" });
      sent.length = 0;
      await notifyPartEvents(parts, cad.id);
      expect(sent).toEqual([]);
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

    it("tells admins once of a new join request, by name only", async () => {
      await db.delete(schema.joinRequests);
      const ask = async (name: string) => {
        const userId = randomUUID();
        await db.insert(schema.joinRequests).values({ userId, email: `${userId}@t.org`, name });
        await notifyJoinRequest(userId, name);
        return userId;
      };
      const first = await ask("Noa Levi");
      expect(to()).toEqual([admin.id]);
      expect(sent[0].payload).toMatchObject({ body: "Noa Levi asked to join", url: "/members", tag: "join" });
      sent.length = 0;
      await notifyJoinRequest(first, "Noa Levi");
      expect(sent).toEqual([]);
      // Google sent no name, so the email stands in for it: it stays out of the notification.
      await ask("someone@t.org");
      expect(sent.map((s) => s.payload.body)).toEqual(["2 people are waiting to join"]);
      sent.length = 0;
      // Already answered by the time it would go out.
      await notifyJoinRequest(randomUUID(), "Gone");
      expect(sent).toEqual([]);
      await db.delete(schema.joinRequests);
    });

    it("tells admins of overdue lends and the Onshape year once a day's run", async () => {
      const [lend] = await db.insert(schema.lends).values({ team: `T${tag}`, lentOn: "2026-12-01", returnBy: "2026-12-10" }).returning();
      lendIds.push(lend.id);
      await db.insert(schema.lendItems).values({ lendId: lend.id, name: "Custom gear", count: 1 });
      const [back] = await db.insert(schema.lends).values({ team: `B${tag}`, lentOn: "2026-12-01", returnBy: "2026-12-10" }).returning();
      lendIds.push(back.id);
      await db.insert(schema.lendItems).values({ lendId: back.id, name: "Returned gear", count: 1, returnedAt: new Date() });
      await db.insert(schema.parts).values({ systemId: system.id, classification: "cots", designState: "In Route", displayName: "Late bearing", quantity: 1, cotsDeliveryDate: "2026-12-10" });
      await db.delete(schema.pushSent).where(eq(schema.pushSent.key, "late:2026-12-13"));

      const now = new Date("2026-12-13T06:00:00Z");
      await pushDaily(now);
      const mine = sent.filter((s) => s.payload.tag === `lend:${lend.id}`);
      expect(mine.map((s) => s.endpoint.split("/").pop())).toEqual([admin.id]);
      expect(mine[0].payload.body).toBe(`T${tag} was due to return our parts 3 days ago`);
      expect(sent.some((s) => s.payload.tag === `lend:${back.id}`)).toBe(false);
      // 92 % used: past both lines, one notification at 90 %.
      expect(sent.filter((s) => s.payload.tag === "onshape").map((s) => s.payload.body)).toEqual([`The team has used 90% of the year's Onshape calls (${YEARLY_CALLS - YEARLY_CALLS * 0.92} left)`]);

      // An order In Route past its delivery date: one summary for the day.
      expect(sent.filter((s) => s.payload.tag === "late").map((s) => s.endpoint.split("/").pop())).toEqual([admin.id]);

      sent.length = 0;
      await pushDaily(now);
      expect(sent.filter((s) => s.payload.tag === `lend:${lend.id}` || s.payload.tag === "onshape" || s.payload.tag === "late")).toEqual([]);
    });
  });
