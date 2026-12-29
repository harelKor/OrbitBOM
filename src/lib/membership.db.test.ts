// Runs against a real Postgres when TEST_DATABASE_URL is set (migrated with npm run db:migrate).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("membership (database): set TEST_DATABASE_URL", () => {});
else describe("membership (database)", async () => {
  process.env.DATABASE_URL = url;
  process.env.ADMIN_EMAILS = "boss@team1690.org";
  const { db, schema } = await import("@/db");
  const m = await import("./membership");
  const { eq } = await import("drizzle-orm");

  const user = (email: string) => ({ id: randomUUID(), email, name: email, avatarUrl: null });

  beforeAll(async () => {
    await db.delete(schema.invites);
    await db.delete(schema.joinRequests);
    await db.delete(schema.members);
  });
  afterAll(async () => {
    await db.delete(schema.invites);
    await db.delete(schema.joinRequests);
    await db.delete(schema.members);
  });

  it("makes a listed email an admin on first sign-in", async () => {
    const boss = await m.resolveMembership(user("boss@team1690.org"));
    expect(boss?.isAdmin).toBe(true);
  });

  it("puts an unknown user on the join-request list, then approval makes them a member on that team", async () => {
    const u = user("student@team1690.org");
    expect(await m.resolveMembership(u)).toBeNull();
    expect(await m.resolveMembership(u)).toBeNull(); // signing in again doesn't duplicate
    await m.approveJoinRequest(u.id, "cad");
    await m.approveJoinRequest(u.id, "build"); // a second admin's tap changes nothing
    const member = await m.resolveMembership(u);
    expect(member).toMatchObject({ isAdmin: false, team: "cad", systemId: null });
    const left = await db.select().from(schema.joinRequests).where(eq(schema.joinRequests.userId, u.id));
    expect(left).toHaveLength(0);
  });

  it("lets in everyone the admin saw at once, and nobody else", async () => {
    const [a, b, denied, later] = ["a", "b", "denied", "later"].map((n) => user(`${n}@briefing.org`));
    for (const u of [a, b, denied, later]) await m.resolveMembership(u);
    await db.update(schema.joinRequests).set({ status: "denied" }).where(eq(schema.joinRequests.userId, denied.id));
    const seen = [a.id, b.id, denied.id];
    expect(await m.approveJoinRequests(seen, "build")).toBe(2);
    expect(await m.approveJoinRequests(seen, "build")).toBe(0); // a second admin's press
    expect(await m.approveJoinRequests([], "build")).toBe(0);
    expect(await m.resolveMembership(a)).toMatchObject({ isAdmin: false, team: "build" });
    expect(await m.resolveMembership(denied)).toBeNull();
    expect(await m.resolveMembership(later)).toBeNull();
  });

  it("lets a removed member ask again without signing in again; a denied one stays denied", async () => {
    const u = user("back@team1690.org");
    vi.doMock("@/lib/auth", () => ({ getUser: async () => u }));
    vi.doMock("next/cache", () => ({ revalidatePath: () => {} }));
    const { askToJoin } = await import("@/app/pending/actions");
    const mine = () => db.select().from(schema.joinRequests).where(eq(schema.joinRequests.userId, u.id));
    await db.insert(schema.members).values({ userId: u.id, email: u.email, name: u.name });
    await db.delete(schema.members).where(eq(schema.members.userId, u.id));
    expect(await mine()).toEqual([]);
    await askToJoin();
    expect(await mine()).toMatchObject([{ status: "pending" }]);
    await db.update(schema.joinRequests).set({ status: "denied" }).where(eq(schema.joinRequests.userId, u.id));
    await askToJoin();
    expect(await mine()).toMatchObject([{ status: "denied" }]);
  });

  it("leaves someone who is already a member as they are", async () => {
    const boss = (await db.select().from(schema.members).where(eq(schema.members.isAdmin, true)))[0];
    await db.insert(schema.joinRequests).values({ userId: boss.userId, email: boss.email, name: "Old request" });
    await m.approveJoinRequest(boss.userId, "build");
    const [after] = await db.select().from(schema.members).where(eq(schema.members.userId, boss.userId));
    expect(after).toEqual(boss);
    expect(await db.select().from(schema.joinRequests).where(eq(schema.joinRequests.userId, boss.userId))).toHaveLength(0);
  });

  it("redeems an invite once", async () => {
    const [admin] = await db.select().from(schema.members).where(eq(schema.members.isAdmin, true));
    await db.insert(schema.invites).values({
      token: "tok1",
      createdBy: admin.id,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const a = await m.resolveMembership(user("a@x.org"), "tok1");
    expect(a).not.toBeNull();
    expect(await m.resolveMembership(user("b@x.org"), "tok1")).toBeNull();
  });

  it("ignores an expired invite", async () => {
    const [admin] = await db.select().from(schema.members).where(eq(schema.members.isAdmin, true));
    await db.insert(schema.invites).values({
      token: "old",
      createdBy: admin.id,
      expiresAt: new Date(Date.now() - 1000),
    });
    expect(await m.resolveMembership(user("c@x.org"), "old")).toBeNull();
  });
});
