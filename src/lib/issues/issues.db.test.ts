// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("robot issues (database): set TEST_DATABASE_URL", () => {});
else
  describe("robot issues (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const { applyPartChanges } = await import("@/lib/parts/apply");
    const { restoreFromTrash } = await import("@/lib/trash");
    const issues = await import("./issues");
    const { brokenParts, noSpareLeft } = await import("./broken");
    const { seasonIssues, openIssueCounts } = await import("@/lib/data/issues");
    const { robots, systems, parts, members, robotIssues, inventoryItems, inventoryCategories, reviewComments, deletedRecords } = schema;

    const tag = randomUUID().slice(0, 6);
    // A season of its own, so other tests' robots stay out of its lists.
    const year = 3000 + Math.floor(Math.random() * 5000);
    const did = randomUUID().replaceAll("-", "").slice(0, 24);
    const url1 = `https://cad.onshape.com/documents/${did}/w/bbbbbbbbbbbbbbbbbbbbbbbb/e/cccccccccccccccccccccccc`;
    const url2 = url1.replace("/w/bbbbbbbbbbbbbbbbbbbbbbbb", "/w/dddddddddddddddddddddddd");
    const [a, b, fab] = await db
      .insert(robots)
      .values([
        { name: `Issue A ${tag}`, year, kind: "robot_a", phase: "playing" },
        { name: `Issue B ${tag}`, year, kind: "robot_b", phase: "playing" },
        { name: `Issue Fab ${tag}`, year, kind: "practice", phase: "fab" },
      ])
      .returning();
    const [arm, armB, fabSystem] = await db
      .insert(systems)
      .values([
        { robotId: a.id, name: "Arm", assemblyUrl: url1 },
        { robotId: b.id, name: "Arm", assemblyUrl: url2 },
        { robotId: fab.id, name: "Arm" },
      ])
      .returning();
    const [me] = await db.insert(members).values({ userId: randomUUID(), email: `issue-${tag}@example.com`, name: `Tester ${tag}` }).returning();
    const [category] = await db.insert(inventoryCategories).values({ id: `issues-${tag}`, label: `Issues ${tag}`, group: "hardware" }).returning();
    const [item] = await db.insert(inventoryItems).values({ name: `Bearing ${tag}`, category: category.id, inStock: 3 }).returning();

    const made = { classification: "inhouse" as const, process1: "laser", material: "6061 5mm", designState: "In Stock" };
    const cad = { sourceDid: did, sourceEid: "eeeeeeeeeeeeeeeeeeeeeeee", onshapePartId: "JHD" };
    const [plate, plateB, bearing, fabPart] = await db
      .insert(parts)
      .values([
        { systemId: arm.id, onshapeName: "Plate", partNumber: "1690-27-421-01", ...made, ...cad, quantity: 4, inRobot: 4, spareQty: 2 },
        { systemId: armB.id, onshapeName: "Plate", partNumber: "1690-27-421-01", ...made, ...cad, quantity: 4 },
        { systemId: arm.id, onshapeName: "Bearing", classification: "cots" as const, designState: "In Stock", quantity: 2, inRobot: 2, inventoryItemId: item.id },
        { systemId: fabSystem.id, onshapeName: "Plate", ...made, quantity: 1 },
      ])
      .returning();
    const [spare] = await db.insert(parts).values({ systemId: arm.id, spareOf: plate.id, isManual: true, displayName: "Plate", ...made, quantity: 2 }).returning();

    afterAll(async () => {
      await db.delete(deletedRecords).where(eq(deletedRecords.deletedBy, me.id));
      await db.delete(robots).where(inArray(robots.id, [a.id, b.id, fab.id]));
      await db.delete(inventoryItems).where(eq(inventoryItems.id, item.id));
      await db.delete(inventoryCategories).where(eq(inventoryCategories.id, category.id));
      await db.delete(members).where(eq(members.id, me.id));
    });

    const base = { robotId: a.id, about: "part" as const, kind: "broke" as const, systemId: null, partId: plate.id, what: "Bent", photos: [], quantity: 1, during: "match" as const, event: "ISR 1", match: "12", fix: null };
    const partRow = async (id: string) => (await db.select().from(parts).where(eq(parts.id, id)))[0];
    const issueRow = async (id: string) => (await db.select().from(robotIssues).where(eq(robotIssues.id, id)))[0];
    const stock = async () => (await db.select({ n: inventoryItems.inStock }).from(inventoryItems).where(eq(inventoryItems.id, item.id)))[0].n;
    const refused = (work: Promise<unknown>, why: RegExp) => expect(work).rejects.toThrow(why);

    it("opens only on a playing robot, by a member with a team, with something to go by", async () => {
      await refused(issues.createIssue(me, "build", { ...base, robotId: fab.id, partId: fabPart.id }), /Playing/);
      await refused(issues.createIssue(me, "none", base), /team/);
      await refused(issues.createIssue(me, "build", { ...base, what: " " }), /photo/);
      // Another robot's part.
      await refused(issues.createIssue(me, "build", { ...base, partId: plateB.id }), /gone/);
    });

    it("a spare goes in and comes back when another choice is made; the part itself isn't touched", async () => {
      const { id } = await issues.createIssue(me, "build", { ...base, fix: "spare" });
      expect(await issueRow(id)).toMatchObject({ state: "open", partName: "Plate", partCode: "1690-27-421-01", systemId: arm.id, taken: [{ partId: spare.id, count: 1 }] });
      expect((await partRow(spare.id)).inRobot).toBe(1);
      expect(await partRow(plate.id)).toMatchObject({ inRobot: 4, designState: "In Stock" });
      expect((await issues.inPlaceOf(await partRow(plate.id), "build")).spares).toBe(1);
      await refused(issues.createIssue(me, "build", { ...base, quantity: 2, fix: "spare" }), /enough/);
      await issues.setIssueFix(me, "build", id, "repair");
      expect((await partRow(spare.id)).inRobot).toBe(0);
      expect(await issueRow(id)).toMatchObject({ fix: "repair", taken: [] });
    });

    it("a spare of another version than the robot's part is shown, never taken", async () => {
      const snap = (shapeSig: string) => ({ name: "Plate", quantity: 4, material: "6061 5mm", thumbnailRev: null, shapeSig, studio: null, onshapePartId: null, flatPartId: null, versionLabel: null, versionName: null, status: "Released", at: "2027-01-01T10:00:00Z" });
      const was = [await partRow(plate.id), await partRow(spare.id)].map((p) => p.releasedSnapshot);
      await db.update(parts).set({ releasedSnapshot: snap("new") }).where(eq(parts.id, plate.id));
      await db.update(parts).set({ releasedSnapshot: snap("old") }).where(eq(parts.id, spare.id));
      expect(await issues.inPlaceOf(await partRow(plate.id), "build")).toMatchObject({ spares: 0, wrongSpares: 2 });
      await refused(issues.createIssue(me, "build", { ...base, fix: "spare" }), /enough/);
      expect((await partRow(spare.id)).inRobot).toBe(0);
      await db.update(parts).set({ releasedSnapshot: was[0] }).where(eq(parts.id, plate.id));
      await db.update(parts).set({ releasedSnapshot: was[1] }).where(eq(parts.id, spare.id));
    });

    it("a new one is released as a copy; Fixed waits for it, then puts both counts right once", async () => {
      const { id } = await issues.createIssue(me, "build", { ...base, quantity: 2, fix: "make" });
      const issue = await issueRow(id);
      expect(await partRow(issue.fixPartId!)).toMatchObject({ spareOf: plate.id, quantity: 2, designState: "Released" });
      expect((await partRow(plate.id)).inRobot).toBe(2);
      await refused(issues.markIssueFixed(me, "build", id), /in stock/);
      await applyPartChanges([issue.fixPartId!], { status: "In Stock" }, { memberId: null, via: "ui" });
      // Waited for by this issue, so it isn't a spare for another one.
      expect((await issues.inPlaceOf(await partRow(plate.id), "build")).spares).toBe(2);
      await issues.markIssueFixed(me, "build", id);
      expect((await partRow(plate.id)).inRobot).toBe(4);
      expect((await partRow(issue.fixPartId!)).inRobot).toBe(2);
      await issues.reopenIssue(me, "build", id);
      await issues.markIssueFixed(me, "build", id);
      expect((await partRow(plate.id)).inRobot).toBe(4);
      expect((await partRow(issue.fixPartId!)).inRobot).toBe(2);
    });

    it("a copy nobody started goes to the trash when the fix changes, and the robot has its part back", async () => {
      const { id } = await issues.createIssue(me, "build", { ...base, fix: "make" });
      const copy = (await issueRow(id)).fixPartId!;
      expect((await partRow(plate.id)).inRobot).toBe(3);
      await issues.setIssueFix(me, "build", id, null);
      expect(await partRow(copy)).toBeUndefined();
      expect((await partRow(plate.id)).inRobot).toBe(4);
    });

    it("a bought part comes off the shelf, and goes back when the issue is deleted; restoring takes nothing", async () => {
      const bought = { ...base, partId: bearing.id };
      // 2 of the 3 counted are in the robot.
      expect(await issues.inPlaceOf(await partRow(bearing.id), "build")).toMatchObject({ bought: true, shelf: 1 });
      await refused(issues.createIssue(me, "build", { ...bought, quantity: 2, fix: "shelf" }), /shelf/);
      await db.update(inventoryItems).set({ inStock: 4 }).where(eq(inventoryItems.id, item.id));
      const { id } = await issues.createIssue(me, "build", { ...bought, quantity: 2, fix: "shelf" });
      expect(await issueRow(id)).toMatchObject({ partName: `Bearing ${tag}` });
      expect(await stock()).toBe(2);
      expect(await issues.inPlaceOf(await partRow(bearing.id), "build")).toMatchObject({ shelf: 0 });
      await refused(issues.createIssue(me, "build", { ...bought, quantity: 1, fix: "shelf" }), /shelf/);
      expect(await stock()).toBe(2);
      await refused(issues.deleteIssue({ ...me, id: randomUUID() }, "build", id), /admin/);
      await issues.deleteIssue(me, "build", id);
      expect(await stock()).toBe(4);
      expect(await issueRow(id)).toBeUndefined();
      const [record] = await db.select().from(deletedRecords).where(eq(deletedRecords.kind, "issue"));
      await restoreFromTrash(record.id);
      expect(await issueRow(id)).toMatchObject({ what: "Bent", fix: null, taken: [] });
      expect(await stock()).toBe(4);
    });

    it("goes to its owner, Fixed, then Closed by CAD with the cause; Make it stronger writes one comment", async () => {
      const { id } = await issues.createIssue(me, "build", base);
      await issues.setIssueOwner(me, "build", id, me.id);
      expect(await issueRow(id)).toMatchObject({ state: "on_it", ownerId: me.id });
      await issues.setIssueOwner(me, "build", id, null);
      expect((await issueRow(id)).state).toBe("open");
      const closing = { causeKind: "weak" as const, cause: "Too thin", change: "stronger" as const, lesson: "5 mm" };
      await refused(issues.closeIssue(me, "cad", id, closing), /Fixed first/);
      // A used spare nobody mentioned would still count as ready.
      await refused(issues.markIssueFixed(me, "build", id), /in its place/);
      await issues.setIssueFix(me, "build", id, "repair");
      await issues.markIssueFixed(me, "build", id);
      await refused(issues.closeIssue(me, "build", id, closing), /CAD/);
      await refused(issues.closeIssue(me, "cad", id, { ...closing, causeKind: null }), /why/);
      await issues.closeIssue(me, "cad", id, closing);
      const closed = await issueRow(id);
      expect(closed).toMatchObject({ state: "closed", causeKind: "weak", change: "stronger", lesson: "5 mm", closedBy: me.id });
      await issues.makeStronger(me, "cad", id);
      const comments = await db.select().from(reviewComments).where(eq(reviewComments.robotId, a.id));
      expect(comments.map((c) => c.id)).toEqual([closed.commentId]);
      expect(comments[0].body).toMatch(/^Make it stronger\.\nBroke \d times\.\nBent\nWhy: Too thin\n5 mm$/);
      await refused(issues.reopenIssue(me, "build", id), /CAD/);
      await issues.reopenIssue(me, "cad", id);
      expect((await issueRow(id)).state).toBe("fixed");
    });

    it("the other robot gets one linked issue while it plays too, not counted as a breakage", async () => {
      const { id } = await issues.createIssue(me, "build", base);
      const other = await issues.otherRobotOf(await issueRow(id));
      expect(other).toMatchObject({ robotId: b.id, label: "Robot B", systemId: armB.id, partId: plateB.id });
      const there = await issues.fixOnOther(me, "build", id);
      expect(await issues.fixOnOther(me, "build", id)).toEqual(there);
      expect(await issueRow(there.id)).toMatchObject({ kind: "change", robotId: b.id, partId: plateB.id, fromIssueId: id, fix: null });
      await db.update(robots).set({ phase: "assembly" }).where(eq(robots.id, b.id));
      expect(await issues.otherRobotOf(await issueRow(id))).toBeNull();
      await refused(issues.markIssueFixed(me, "build", there.id), /Playing/);
      await db.update(robots).set({ phase: "playing" }).where(eq(robots.id, b.id));

      const season = await seasonIssues(a.id);
      const broke = season.filter((i) => i.partName === "Plate" && i.kind === "broke");
      const view = season.find((i) => i.id === there.id)!;
      expect(view).toMatchObject({ robotName: "Robot B", systemName: "Arm", from: { id, robot: "Robot A" }, timesBroke: broke.length });
      expect((await openIssueCounts()).get(b.id)).toBe(1);
      const [worst] = await brokenParts(year);
      expect(worst).toMatchObject({ partName: "Plate", times: broke.length, robotIds: [a.id] });
      expect(worst.partIds).toEqual([plate.id]);
      // A bought part's spares are the shelf's, less what systems hold.
      expect((await noSpareLeft(year)).map((p) => p.partName)).not.toContain(`Bearing ${tag}`);
      await db.update(inventoryItems).set({ inStock: 2 }).where(eq(inventoryItems.id, item.id));
      const none = (await noSpareLeft(year)).map((p) => p.partName);
      expect(none.includes("Plate")).toBe(worst.sparesLeft === 0);
      expect(none).toContain(`Bearing ${tag}`);
    });

    it("an issue on a system needs that robot's system", async () => {
      const about = { ...base, about: "system" as const, partId: null };
      await refused(issues.createIssue(me, "build", about), /Pick the system/);
      await refused(issues.createIssue(me, "build", { ...about, systemId: armB.id }), /gone/);
      const { id } = await issues.createIssue(me, "build", { ...about, systemId: arm.id, kind: "change" });
      expect(await issueRow(id)).toMatchObject({ about: "system", kind: "change", partId: null, quantity: 1 });
      await refused(issues.setIssueFix(me, "build", id, "repair"), /broken part/);
    });
  });
