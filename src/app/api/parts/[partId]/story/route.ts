import { NextResponse } from "next/server";
import { and, desc, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { partKey } from "@/lib/model/assembly";
import { partStory, STORY_ROWS } from "@/lib/parts/story";
import { robotClosed } from "@/lib/projectAccess";
import { imageUrl } from "@/lib/storage/r2";
import { isUuid } from "@/lib/uuid";

const { parts, partHistory, members, qaChecks, groupMembers, partGroups, fabTimes, reviewComments, systems } = schema;

// A part's life story for its window (lib/parts/story.ts): read when the member opens it, as a GET so it
// never waits behind a save. Read only. A spare copy tells its own story.
export async function GET(_: Request, { params }: { params: Promise<{ partId: string }> }) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { partId } = await params;
  if (!isUuid(partId)) return NextResponse.json({ error: "Unknown part." }, { status: 404 });
  const [part] = await db
    .select({ id: parts.id, systemId: parts.systemId, did: parts.sourceDid, eid: parts.sourceEid, onshapePartId: parts.onshapePartId, robotId: sql<string | null>`coalesce(${systems.robotId}, ${parts.robotId})` })
    .from(parts)
    .leftJoin(systems, eq(systems.id, parts.systemId))
    .where(eq(parts.id, partId));
  if (!part) return NextResponse.json({ error: "Unknown part." }, { status: 404 });
  if (part.robotId && (await robotClosed(part.robotId))) return NextResponse.json({ error: "This project isn't open to you." }, { status: 403 });
  const key = part.did && part.eid && part.onshapePartId ? partKey(part.did, part.eid, part.onshapePartId) : null;

  const [history, qa, batches, comments] = await Promise.all([
    db
      .select({ batchId: partHistory.batchId, at: partHistory.at, field: partHistory.field, oldValue: partHistory.oldValue, newValue: partHistory.newValue, via: partHistory.via, by: members.name })
      .from(partHistory)
      .leftJoin(members, eq(members.id, partHistory.memberId))
      .where(eq(partHistory.partId, partId))
      .orderBy(desc(partHistory.at))
      .limit(STORY_ROWS),
    db
      .select({ id: qaChecks.id, at: qaChecks.createdAt, outcome: qaChecks.outcome, note: qaChecks.note, items: qaChecks.items, failedCount: qaChecks.failedCount, checkedCount: qaChecks.checkedCount, photoKey: qaChecks.photoKey, by: members.name })
      .from(qaChecks)
      .leftJoin(members, eq(members.id, qaChecks.memberId))
      .where(eq(qaChecks.partId, partId))
      .orderBy(desc(qaChecks.createdAt))
      .limit(50),
    db
      .select({ id: partGroups.id, name: partGroups.name, machine: partGroups.machine, madeBy: partGroups.madeBy, startedAt: fabTimes.startedAt, finishedAt: fabTimes.finishedAt })
      .from(groupMembers)
      .innerJoin(partGroups, eq(partGroups.id, groupMembers.groupId))
      .leftJoin(fabTimes, eq(fabTimes.groupId, partGroups.id))
      .where(and(eq(groupMembers.partId, partId), isNotNull(partGroups.machine))),
    key && part.robotId
      ? db
          .select({ id: reviewComments.id, at: reviewComments.createdAt, body: reviewComments.body, state: reviewComments.state, by: members.name, ai: reviewComments.aiName })
          .from(reviewComments)
          .leftJoin(members, eq(members.id, reviewComments.authorId))
          .where(and(eq(reviewComments.robotId, part.robotId), eq(reviewComments.partKey, key), part.systemId ? or(eq(reviewComments.systemId, part.systemId), isNull(reviewComments.systemId)) : undefined))
          .orderBy(desc(reviewComments.createdAt))
          .limit(50)
      : [],
  ]);
  const photos = new Map(await Promise.all(qa.filter((q) => q.photoKey).map(async (q) => [q.id, await imageUrl(q.photoKey!)] as const)));
  const story = partStory({
    history: history.map((h) => ({ ...h, via: h.via as "ui" | "sync" | "mcp" })),
    qa: qa.map((q) => ({ ...q, failed: q.items.filter((i) => !i.pass).map((i) => i.text), photo: photos.get(q.id) ?? null })),
    batches,
    comments: comments.map((c) => ({ id: c.id, at: c.at, body: c.body, state: c.state, by: c.ai ?? c.by })),
  });
  return NextResponse.json({ story, more: history.length === STORY_ROWS }, { headers: { "Cache-Control": "no-store" } });
}
