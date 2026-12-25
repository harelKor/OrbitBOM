import "server-only";
import { asc, desc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { branchRobotLabel } from "@/config/robotKinds";
import { groupByPart, type IssueState } from "@/lib/issues/rules";
import type { CommentStatus } from "@/lib/reviews/status";
import { releasedQuantity } from "@/lib/parts/released";
import { imageUrl } from "@/lib/storage/r2";
import { thumbKey } from "@/lib/onshape/thumbnails";
import { isDone, partStatusLabel } from "@/lib/status";
import { cachedQuery } from "./cache";
import type { MemberOption } from "./lends";

const { robotIssues, robots, systems, members, parts, reviewComments } = schema;
type Row = typeof robotIssues.$inferSelect;

// An issue as the pages show it. `timesBroke`: how often its part broke, on either robot.
export type IssueView = Pick<
  Row,
  "id" | "robotId" | "systemId" | "partId" | "partKey" | "partCode" | "partName" | "about" | "kind" | "what" | "quantity" | "during" | "event" | "match" | "state" | "reportedBy" | "fix" | "causeKind" | "cause" | "change" | "lesson"
> & {
  robotName: string;
  systemName: string | null;
  thumbUrl: string | null;
  photos: string[];
  happenedAt: string;
  owner: MemberOption | null;
  reportedByName: string | null;
  fixedByName: string | null;
  closedByName: string | null;
  // The new copy being made for it, with its live status; `in`: it's in the robot.
  copy: { id: string; status: string; done: boolean; in: boolean } | null;
  comment: { id: string; state: CommentStatus; systemId: string | null } | null;
  from: { id: string; robotId: string; robot: string } | null;
  timesBroke: number;
};

// Every issue, newest first: a few hundred short rows a season, kept in memory until one changes.
export const allIssues = () => cachedQuery(db.select().from(robotIssues).orderBy(desc(robotIssues.happenedAt), desc(robotIssues.id)), ["robot_issues"]);
const allRobots = () => cachedQuery(db.select({ id: robots.id, name: robots.name, year: robots.year, kind: robots.kind }).from(robots), ["robots"]);
export const robotLabel = (r: { name: string; kind: string }) => branchRobotLabel(r.kind) ?? r.name;

// The side panel's and the dashboard's number: a robot's issues not closed yet.
export async function openIssueCounts(): Promise<Map<string, number>> {
  const rows = await cachedQuery(
    db
      .select({ robotId: robotIssues.robotId, n: sql<number>`count(*)::int` })
      .from(robotIssues)
      .where(inArray(robotIssues.state, ["open", "on_it", "fixed"] satisfies IssueState[]))
      .groupBy(robotIssues.robotId),
    ["robot_issues"],
  );
  return new Map(rows.map((r) => [r.robotId, r.n]));
}

// The issues of every robot of the season the robot is in: its own page's lists, and the season's
// Lessons.
export async function seasonIssues(robotId: string): Promise<IssueView[]> {
  const [rows, robotRows] = await Promise.all([allIssues(), allRobots()]);
  const year = robotRows.find((r) => r.id === robotId)?.year;
  const robotOf = new Map(robotRows.map((r) => [r.id, r]));
  const mine = rows.filter((r) => robotOf.get(r.robotId)?.year === year);
  if (!mine.length) return [];
  const partIds = [...new Set(mine.flatMap((r) => [r.partId, r.fixPartId]).filter((v): v is string => !!v))];
  const commentIds = mine.flatMap((r) => r.commentId ?? []);
  const [memberRows, systemRows, partRows, comments] = await Promise.all([
    memberNames(),
    cachedQuery(db.select({ id: systems.id, name: systems.name }).from(systems), ["systems"]),
    partIds.length
      ? db
          .select({
            id: parts.id,
            classification: parts.classification,
            quantity: parts.quantity,
            releasedQuantity,
            designState: parts.designState,
            process1: parts.process1,
            doneProcess1: parts.doneProcess1,
            addedProcesses: parts.addedProcesses,
            qaHeld: parts.qaHeld,
            cotsQa: parts.cotsQa,
            inRobot: parts.inRobot,
            thumbnailRev: parts.thumbnailRev,
          })
          .from(parts)
          .where(inArray(parts.id, partIds))
      : [],
    commentIds.length ? db.select({ id: reviewComments.id, state: reviewComments.state, systemId: reviewComments.systemId }).from(reviewComments).where(inArray(reviewComments.id, commentIds)) : [],
  ]);
  const nameOf = new Map(memberRows.map((m) => [m.id, m.name]));
  const systemOf = new Map(systemRows.map((s) => [s.id, s.name]));
  const partOf = new Map(partRows.map((p) => [p.id, p]));
  const commentOf = new Map(comments.map((c) => [c.id, c]));
  const issueOf = new Map(rows.map((r) => [r.id, r]));
  const times = timesBroke(rows);
  const name = (id: string | null) => (id && nameOf.get(id)) || null;
  return Promise.all(
    mine.map(async (r): Promise<IssueView> => {
      const part = r.partId ? partOf.get(r.partId) : undefined;
      const copy = r.fix === "make" && r.fixPartId ? partOf.get(r.fixPartId) : undefined;
      const from = r.fromIssueId ? issueOf.get(r.fromIssueId) : undefined;
      return {
        id: r.id,
        robotId: r.robotId,
        robotName: robotLabel(robotOf.get(r.robotId)!),
        systemId: r.systemId,
        systemName: (r.systemId && systemOf.get(r.systemId)) || null,
        partId: r.partId,
        partKey: r.partKey,
        partCode: r.partCode,
        partName: r.partName,
        thumbUrl: part?.thumbnailRev ? await imageUrl(thumbKey(part.id, part.thumbnailRev)) : null,
        about: r.about,
        kind: r.kind,
        what: r.what,
        photos: (await Promise.all(r.photos.map(imageUrl))).filter((u) => u !== null),
        quantity: r.quantity,
        happenedAt: r.happenedAt.toISOString(),
        during: r.during,
        event: r.event,
        match: r.match,
        state: r.state,
        owner: r.ownerId && nameOf.has(r.ownerId) ? { id: r.ownerId, name: nameOf.get(r.ownerId)! } : null,
        reportedBy: r.reportedBy,
        reportedByName: name(r.reportedBy),
        fixedByName: name(r.fixedBy),
        closedByName: name(r.closedBy),
        fix: r.fix,
        copy: copy ? { id: copy.id, status: partStatusLabel(copy), done: isDone(copy), in: r.taken.length > 0 } : null,
        causeKind: r.causeKind,
        cause: r.cause,
        change: r.change,
        lesson: r.lesson,
        comment: (r.commentId && commentOf.get(r.commentId)) || null,
        from: from ? { id: from.id, robotId: from.robotId, robot: robotLabel(robotOf.get(from.robotId)!) } : null,
        timesBroke: times.get(r.id) ?? 0,
      };
    }),
  );
}

// How many times each issue's part broke (0 for one that isn't about a part).
export function timesBroke(rows: readonly Row[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const g of groupByPart(rows.filter((r) => r.about === "part"))) {
    const n = g.filter((r) => r.kind === "broke").length;
    for (const r of g) out.set(r.id, n);
  }
  return out;
}

export const memberNames = (): Promise<MemberOption[]> => cachedQuery(db.select({ id: members.id, name: members.name }).from(members).orderBy(asc(members.name)), ["members"]);
// Who a job can be given to: anyone with a team, and admins.
export const issueOwners = (): Promise<MemberOption[]> =>
  cachedQuery(db.select({ id: members.id, name: members.name }).from(members).where(or(isNotNull(members.team), eq(members.isAdmin, true))).orderBy(asc(members.name)), ["members"]);
