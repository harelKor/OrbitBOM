import "server-only";
import { eq, gte, sql, sum } from "drizzle-orm";
import { db, schema } from "@/db";
import { monthStart, splitMonth, type MonthSplit } from "./usageSplit";

const { members, onshapeUsage, onshapeUsageBy } = schema;

// One more call on the day's line for this account and flow (onshapeClient, after the team's count
// took it). The same one upsert per call as onshape_usage: the split never refuses or slows a call.
export async function countFlow(day: string, memberId: string, flow: string, background: boolean) {
  const bg = background ? 1 : 0;
  await db
    .insert(onshapeUsageBy)
    .values({ day, memberId, flow, calls: 1, background: bg })
    .onConflictDoUpdate({
      target: [onshapeUsageBy.day, onshapeUsageBy.memberId, onshapeUsageBy.flow],
      set: { calls: sql`${onshapeUsageBy.calls} + 1`, background: sql`${onshapeUsageBy.background} + ${bg}` },
    });
}

// This UTC month's calls for Profile: the team's total from onshape_usage, split by flow and member.
export async function monthUsage(viewer: { id: string; isAdmin: boolean }, today = new Date().toISOString().slice(0, 10)): Promise<MonthSplit & { month: string }> {
  const from = monthStart(today);
  const [rows, [team]] = await Promise.all([
    db
      .select({ memberId: onshapeUsageBy.memberId, name: members.name, flow: onshapeUsageBy.flow, calls: sql<number>`sum(${onshapeUsageBy.calls})::int` })
      .from(onshapeUsageBy)
      .leftJoin(members, eq(members.id, onshapeUsageBy.memberId))
      .where(gte(onshapeUsageBy.day, from))
      .groupBy(onshapeUsageBy.memberId, members.name, onshapeUsageBy.flow),
    db.select({ n: sum(onshapeUsage.calls) }).from(onshapeUsage).where(gte(onshapeUsage.day, from)),
  ]);
  return { month: from.slice(0, 7), ...splitMonth(rows, Number(team?.n ?? 0), { id: viewer.id, everyone: viewer.isAdmin }) };
}
