import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db, schema } from "@/db";
import { getMember, requireMember, type Member } from "@/lib/auth";
import { cachedQuery } from "@/lib/data/cache";
import { lendOpen, listLends } from "@/lib/data/lends";
import { listShellRobots, type ShellRobot } from "@/lib/data/shell";
import { getMode } from "@/lib/mode";

// Which projects a Build Team member may open (Harel, 2026-12-23). An admin marks the team's project in
// its gear (`robots.build_team`); it opens by itself, and every other one is dimmed until an admin
// approves the member's request on Members (`project_access`). An admin in Build mode sees it the
// same way. With no project marked, or in any other mode, everything is open.
// It keeps the team on its project's pages; Orders, Inventory and search still hold every
// project's parts.
const { robots, projectAccess: access } = schema;

export type Access = { auto: string; open: ReadonlySet<string>; requested: ReadonlySet<string> };

export async function accessFor(memberId: string): Promise<Access | null> {
  const [marked, rows] = await Promise.all([
    cachedQuery(db.select({ id: robots.id }).from(robots).where(eq(robots.buildTeam, true)).orderBy(desc(robots.year), asc(robots.name)), ["robots"]),
    cachedQuery(db.select({ robotId: access.robotId, granted: access.granted }).from(access).where(eq(access.memberId, memberId)), ["project_access"]),
  ]);
  if (!marked.length) return null;
  return {
    auto: marked[0].id,
    open: new Set([...marked.map((r) => r.id), ...rows.filter((r) => r.granted).map((r) => r.robotId)]),
    requested: new Set(rows.filter((r) => !r.granted).map((r) => r.robotId)),
  };
}

// The signed-in member's, once per render; null = every project is open.
export const myAccess = cache(async (): Promise<Access | null> => {
  const [member, mode] = await Promise.all([getMember(), getMode()]);
  return member && mode === "build" ? accessFor(member.id) : null;
});

// The Projects panel's list as this member sees it.
export const listMyRobots = cache(async (): Promise<ShellRobot[]> => {
  const [all, mine] = await Promise.all([listShellRobots(), myAccess()]);
  return mine ? all.map((r) => ({ ...r, locked: !mine.open.has(r.id), requested: mine.requested.has(r.id), auto: r.id === mine.auto })) : all;
});

// The projects things can be lent to (Lent items → Lend to project), by name: the app's, then the ones
// typed there with "+ New project" that still have something (Harel, 2026-12-28).
export async function lendProjects(): Promise<string[]> {
  const [robots, lends] = await Promise.all([listMyRobots(), listLends()]);
  const typed = lends.filter((l) => l.kind === "project" && lendOpen(l)).map((l) => l.team);
  return [...new Set([...robots.filter((r) => r.folder !== "old" && !r.locked).map((r) => r.name), ...typed])];
}

// For every page of a project: the member, or off to the page that asks for access.
export async function requireProjectMember(robotId: string): Promise<Member> {
  const [member, mine] = await Promise.all([requireMember(), myAccess()]);
  if (mine && !mine.open.has(robotId)) redirect(`/project-access/${robotId}`);
  return member;
}

// The same for an address that answers with a robot's data in place of its page.
export async function robotClosed(robotId: string): Promise<boolean> {
  const mine = await myAccess();
  return !!mine && !mine.open.has(robotId);
}

// The same for an address that answers with a system's data in place of its page: true when the
// system's project is closed to the member.
export async function systemClosed(systemId: string): Promise<boolean> {
  const mine = await myAccess();
  if (!mine) return false;
  const [system] = await db.select({ robotId: schema.systems.robotId }).from(schema.systems).where(eq(schema.systems.id, systemId));
  return !!system && !mine.open.has(system.robotId);
}

export async function requestAccess(memberId: string, robotId: string): Promise<{ error?: string }> {
  const [robot] = await db.select({ id: robots.id }).from(robots).where(eq(robots.id, robotId));
  if (!robot) return { error: "That project is gone." };
  await db.insert(access).values({ memberId, robotId }).onConflictDoNothing();
  return {};
}

// Approve only answers a request that's still there: the member may have been removed meanwhile.
export async function grantAccess(memberId: string, robotId: string) {
  await db.update(access).set({ granted: true }).where(and(eq(access.memberId, memberId), eq(access.robotId, robotId)));
}

// Refuses a request or ends an access.
export async function endAccess(memberId: string, robotId: string) {
  await db.delete(access).where(and(eq(access.memberId, memberId), eq(access.robotId, robotId)));
}

// Marks the Build Team's project (one at a time), or none.
export async function markBuildProject(robotId: string, on: boolean) {
  await db.transaction(async (tx) => {
    await tx.update(robots).set({ buildTeam: false }).where(eq(robots.buildTeam, true));
    if (on) await tx.update(robots).set({ buildTeam: true }).where(eq(robots.id, robotId));
  });
}

// Members: every open request and access, with the project's name.
export async function listAccess() {
  return db
    .select({ memberId: access.memberId, robotId: access.robotId, granted: access.granted, robotName: robots.name })
    .from(access)
    .innerJoin(robots, eq(robots.id, access.robotId))
    .orderBy(asc(access.createdAt));
}
