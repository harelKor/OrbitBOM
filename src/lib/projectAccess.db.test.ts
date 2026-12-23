// Runs against a real Postgres when TEST_DATABASE_URL is set (migrated with npm run db:migrate).
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// The Build Team's project and the access an admin gives one member (Harel, 2026-12-23).
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("project access (database): set TEST_DATABASE_URL", () => {});
else describe("project access (database)", async () => {
  process.env.DATABASE_URL = url;
  const lib = await import("./projectAccess");
  const { db, schema } = await import("@/db");
  const robotIds: string[] = [];
  const memberIds: string[] = [];

  beforeAll(async () => {
    const robots = await db
      .insert(schema.robots)
      .values(["Theirs", "Other", "Third"].map((name) => ({ name, year: 2099 })))
      .returning({ id: schema.robots.id });
    robotIds.push(...robots.map((r) => r.id));
    const members = await db
      .insert(schema.members)
      .values([1, 2].map((n) => ({ userId: crypto.randomUUID(), email: `access-${n}-${crypto.randomUUID()}@test.local`, name: `Builder ${n}`, team: "build" as const })))
      .returning({ id: schema.members.id });
    memberIds.push(...members.map((m) => m.id));
  });
  afterAll(async () => {
    await db.delete(schema.members).where(inArray(schema.members.id, memberIds));
    await db.delete(schema.robots).where(inArray(schema.robots.id, robotIds));
  });

  it("leaves everything open until a project is marked, and marks one at a time", async () => {
    await lib.markBuildProject(robotIds[1], false);
    expect(await lib.accessFor(memberIds[0])).toBeNull();
    await lib.markBuildProject(robotIds[1], true);
    await lib.markBuildProject(robotIds[0], true);
    const marked = await db.select({ id: schema.robots.id }).from(schema.robots).where(eq(schema.robots.buildTeam, true));
    expect(marked.map((r) => r.id)).toEqual([robotIds[0]]);
    const mine = await lib.accessFor(memberIds[0]);
    expect(mine?.auto).toBe(robotIds[0]);
    expect([...mine!.open]).toEqual([robotIds[0]]);
  });

  it("opens a requested project for that member only, until it's ended", async () => {
    await lib.requestAccess(memberIds[0], robotIds[1]);
    await lib.requestAccess(memberIds[0], robotIds[1]);
    let mine = await lib.accessFor(memberIds[0]);
    expect(mine!.requested.has(robotIds[1])).toBe(true);
    expect(mine!.open.has(robotIds[1])).toBe(false);

    await lib.grantAccess(memberIds[0], robotIds[1]);
    mine = await lib.accessFor(memberIds[0]);
    expect(mine!.open.has(robotIds[1])).toBe(true);
    expect(mine!.requested.size).toBe(0);
    expect((await lib.accessFor(memberIds[1]))!.open.has(robotIds[1])).toBe(false);
    // Asking again doesn't take a given access back to a request.
    await lib.requestAccess(memberIds[0], robotIds[1]);
    expect((await lib.accessFor(memberIds[0]))!.open.has(robotIds[1])).toBe(true);

    await lib.endAccess(memberIds[0], robotIds[1]);
    expect((await lib.accessFor(memberIds[0]))!.open.has(robotIds[1])).toBe(false);
  });

  it("gives nothing without a request, and refuses a project that's gone", async () => {
    await lib.grantAccess(memberIds[1], robotIds[2]);
    expect((await lib.accessFor(memberIds[1]))!.open.has(robotIds[2])).toBe(false);
    expect((await lib.requestAccess(memberIds[1], crypto.randomUUID())).error).toBeTruthy();
  });
});
