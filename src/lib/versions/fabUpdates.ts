import "server-only";
import { and, desc, eq, gt, isNull, ne, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";

const { parts, partReleases, systems, members } = schema;

// Shop Fab's "this part was updated" notice (Harel, 2026-12-22): a part whose newest fab lock came
// from an "Update fab version" pressed outside Shop Fab (a BOM card, a part window), by someone
// else, in the last NOTICE_DAYS. Each member closes it for themself: whoever is making the part
// should still see it after a teammate closed theirs.
export type FabUpdateNotice = { id: string; partId: string; by: string | null; at: string };

const NOTICE_DAYS = 30;

export async function listFabUpdateNotices(robotId: string, memberId: string): Promise<FabUpdateNotice[]> {
  // Each of the robot's parts' newest release or update; a later release replaces an update.
  const latest = db
    .selectDistinctOn([partReleases.partId], { id: partReleases.id, partId: partReleases.partId, via: partReleases.via, memberId: partReleases.memberId, at: partReleases.at, dismissedBy: partReleases.dismissedBy })
    .from(partReleases)
    .innerJoin(parts, eq(parts.id, partReleases.partId))
    .innerJoin(systems, eq(systems.id, parts.systemId))
    .where(eq(systems.robotId, robotId))
    .orderBy(partReleases.partId, desc(partReleases.at))
    .as("latest");
  const rows = await db
    .select({ id: latest.id, partId: latest.partId, at: latest.at, by: members.name })
    .from(latest)
    .leftJoin(members, eq(members.id, latest.memberId))
    .where(
      and(
        eq(latest.via, "bom"),
        or(isNull(latest.memberId), ne(latest.memberId, memberId)),
        sql`not (${memberId}::uuid = any(${latest.dismissedBy}))`,
        gt(latest.at, sql`now() - make_interval(days => ${NOTICE_DAYS})`),
      ),
    );
  return rows.map((r) => ({ id: r.id, partId: r.partId, by: r.by, at: r.at.toISOString() }));
}

// Closes one notice for this member only.
export async function dismissFabUpdateNotice(id: string, memberId: string) {
  await db
    .update(partReleases)
    .set({ dismissedBy: sql`array_append(${partReleases.dismissedBy}, ${memberId}::uuid)` })
    .where(and(eq(partReleases.id, id), sql`not (${memberId}::uuid = any(${partReleases.dismissedBy}))`));
}
