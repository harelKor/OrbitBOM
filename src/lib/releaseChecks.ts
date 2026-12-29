import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { releaseGroups, type ReleaseGroup } from "@/config/checklists";
import { db, schema } from "@/db";
import { loadReleaseNumbers, type ReleaseNumbers } from "@/lib/data/integration";
import { versionLabel } from "@/lib/versions/label";

// The release checklist's ticks (Harel, 2026-12-22): kept per system's BOM version, so releasing
// one more part finds the system's lines ticked, and a new BOM version asks them again.
const { releaseChecks, systems, systemVersions, robots, members } = schema;

export type ReleaseTick = { line: string; by: string | null; at: string };
export type SystemRelease = { systemId: string; name: string; version: string | null; groups: ReleaseGroup[]; ticks: ReleaseTick[]; now: ReleaseNumbers | null };

const atVersion = (systemId: string, versionId: string | null) => and(eq(releaseChecks.systemId, systemId), sql`${releaseChecks.versionId} is not distinct from ${versionId}::uuid`);

// `numbers`: false for a member the project is closed to, who still ticks (Orders hold every project)
// but isn't shown its comments.
export async function loadSystemRelease(systemId: string, numbers = true): Promise<SystemRelease | null> {
  const [s] = await db
    .select({ name: systems.name, versionId: systems.currentVersionId, kind: robots.kind, robotId: systems.robotId, seq: systemVersions.seq, onshapeRef: systemVersions.onshapeRef })
    .from(systems)
    .innerJoin(robots, eq(robots.id, systems.robotId))
    .leftJoin(systemVersions, eq(systemVersions.id, systems.currentVersionId))
    .where(eq(systems.id, systemId));
  if (!s) return null;
  const groups = releaseGroups(s.kind);
  const [ticks, now] = await Promise.all([
    db
      .select({ line: releaseChecks.line, by: members.name, at: releaseChecks.createdAt })
      .from(releaseChecks)
      .leftJoin(members, eq(members.id, releaseChecks.memberId))
      .where(atVersion(systemId, s.versionId)),
    numbers ? loadReleaseNumbers(systemId, s.robotId, groups.some((g) => g.id === "robot")) : null,
  ]);
  return {
    systemId,
    name: s.name,
    version: s.versionId ? versionLabel({ seq: s.seq, onshapeRef: s.onshapeRef }) : null,
    groups,
    ticks: ticks.map((t) => ({ ...t, at: t.at.toISOString() })),
    now,
  };
}

export async function setReleaseTick(systemId: string, line: string, on: boolean, memberId: string): Promise<{ error?: string }> {
  return db.transaction(async (tx) => {
    const [s] = await tx.select({ versionId: systems.currentVersionId }).from(systems).where(eq(systems.id, systemId)).for("share");
    if (!s) return { error: "Unknown system." };
    // The first member to tick a line stays the one named on it.
    if (on) await tx.insert(releaseChecks).values({ systemId, versionId: s.versionId, line, memberId }).onConflictDoNothing();
    else await tx.delete(releaseChecks).where(and(atVersion(systemId, s.versionId), eq(releaseChecks.line, line)));
    return {};
  });
}
