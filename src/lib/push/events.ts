import "server-only";
import { and, desc, eq, inArray, isNotNull, isNull, like, lt, ne, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { allowanceYearStart, YEARLY_CALLS } from "@/config/onshapeBudget";
import { ONSHAPE_WARN_AT, SENT_KEEP_DAYS, SENT_WINDOW_MS, type PushKind } from "@/config/push";
import { afterResponse } from "@/lib/later";
import { arrivedMessage, backMessage, commentsMessage, issueMessage, jobMessage, joinMessage, lendMessage, onshapeMessage, qaMessage } from "./messages";
import type { PartEvent } from "./partEvents";
import { sendPush, type PushMessage, type PushTarget } from "./send";
import { vapidKeys } from "./vapid";

// The events that send notifications (plan/web-push.md). Each event has a key; a key is claimed
// before anything is sent, so the same thing never goes out twice (two paths, an undo / redo).

const { pushSent, systems, robots, members, reviewComments, lends, lendItems, partGroups, groupMembers, partHistory, joinRequests, robotIssues } = schema;
const DAY_MS = 24 * 60 * 60 * 1000;

// The keys not sent yet (or last sent longer ago than `windowMs`), marked sent now in one atomic
// statement: two servers' or requests' claims of one key can't both win.
export async function claimKeys(keys: string[], windowMs: number | null): Promise<Set<string>> {
  const unique = [...new Set(keys)];
  if (!unique.length) return new Set();
  const insert = db.insert(pushSent).values(unique.map((key) => ({ key })));
  const rows = await (windowMs == null
    ? insert.onConflictDoNothing()
    : insert.onConflictDoUpdate({
        target: pushSent.key,
        set: { sentAt: sql`now()` },
        setWhere: sql`${pushSent.sentAt} < now() - make_interval(secs => ${windowMs / 1000})`,
      })
  ).returning({ key: pushSent.key });
  return new Set(rows.map((r) => r.key));
}

const claim = (kind: PushKind, keys: string[]) => claimKeys(keys, SENT_WINDOW_MS[kind]);

async function send(target: PushTarget, msg: PushMessage) {
  try {
    return await sendPush(target, msg);
  } catch (err) {
    console.error("push send failed", err);
  }
}

// ---------- Parts (applyEachPartChanges) ----------

// Parts that became Ready for QA, or whose order arrived, in one batch of edits by `by`.
export async function notifyPartEvents(events: PartEvent[], by: string | null) {
  if (!events.length || !vapidKeys()) return;
  const systemIds = [...new Set(events.map((e) => e.systemId).filter((s): s is string => !!s))];
  const sys = systemIds.length ? await db.select({ id: systems.id, robotId: systems.robotId, name: systems.name }).from(systems).where(inArray(systems.id, systemIds)) : [];
  const systemOf = new Map(sys.map((s) => [s.id, s]));
  const robotOf = (e: PartEvent) => e.robotId ?? (e.systemId ? systemOf.get(e.systemId)?.robotId : undefined) ?? null;

  const qa = events.filter((e) => e.kind === "qa");
  const qaClaimed = await claim("qa", qa.map((e) => `qa:${e.partId}`));
  const qaByRobot = new Map<string, string[]>();
  for (const e of qa) {
    const robot = robotOf(e);
    if (robot && qaClaimed.has(`qa:${e.partId}`)) qaByRobot.set(robot, [...(qaByRobot.get(robot) ?? []), e.name]);
  }
  for (const [robot, names] of qaByRobot) await send({ kind: "qa", except: by }, qaMessage(robot, names));

  await tellMakers(events.filter((e) => e.kind === "back"), robotOf, by);

  // Arrivals go to the members of the part's system (members.systemId); a card with no system
  // (a shelf restock) tells nobody.
  const arrived = events.filter((e) => e.kind === "arrived" && e.systemId && systemOf.has(e.systemId));
  const arrivedClaimed = await claim("arrived", arrived.map((e) => `arrived:${e.partId}`));
  const bySystem = new Map<string, string[]>();
  for (const e of arrived) if (arrivedClaimed.has(`arrived:${e.partId}`)) bySystem.set(e.systemId!, [...(bySystem.get(e.systemId!) ?? []), e.name]);
  if (!bySystem.size) return;
  const team = await db.select({ id: members.id, systemId: members.systemId }).from(members).where(inArray(members.systemId, [...bySystem.keys()]));
  for (const [systemId, names] of bySystem) {
    const to = team.filter((m) => m.systemId === systemId).map((m) => m.id);
    const s = systemOf.get(systemId)!;
    if (to.length) await send({ kind: "arrived", to, except: by }, arrivedMessage(s.robotId, systemId, s.name, names));
  }
}

// Parts that failed QA go to whoever made them: the name on the part's batch, or else the last
// member who counted it. The checker (`by`) knows already.
async function tellMakers(back: PartEvent[], robotOf: (e: PartEvent) => string | null, by: string | null) {
  const claimed = await claim("back", back.map((e) => `back:${e.partId}`));
  const mine = back.filter((e) => claimed.has(`back:${e.partId}`));
  if (!mine.length) return;
  const ids = mine.map((e) => e.partId);
  const [named, counted] = await Promise.all([
    db
      .select({ partId: groupMembers.partId, memberId: members.id })
      .from(groupMembers)
      .innerJoin(partGroups, eq(partGroups.id, groupMembers.groupId))
      .innerJoin(members, eq(members.name, partGroups.madeBy))
      .where(inArray(groupMembers.partId, ids)),
    db
      .selectDistinctOn([partHistory.partId], { partId: partHistory.partId, memberId: partHistory.memberId })
      .from(partHistory)
      .where(
        and(
          inArray(partHistory.partId, ids),
          isNotNull(partHistory.memberId),
          by ? ne(partHistory.memberId, by) : undefined,
          or(like(partHistory.field, "doneProcess%"), eq(partHistory.field, "addedProcesses")),
        ),
      )
      .orderBy(partHistory.partId, desc(partHistory.at)),
  ]);
  const makers = new Map<string, Map<string, string[]>>(); // member → robot → parts
  for (const e of mine) {
    const robot = robotOf(e);
    if (!robot) continue;
    const onBatch = named.filter((r) => r.partId === e.partId).map((r) => r.memberId);
    const to = onBatch.length ? onBatch : counted.filter((r) => r.partId === e.partId).map((r) => r.memberId!);
    for (const m of new Set(to)) {
      const robots = makers.get(m) ?? new Map<string, string[]>();
      robots.set(robot, [...(robots.get(robot) ?? []), e.name]);
      makers.set(m, robots);
    }
  }
  for (const [m, robots] of makers) for (const [robot, names] of robots) await send({ kind: "back", to: [m], except: by }, backMessage(robot, names));
}

// ---------- Shop Fab batches (updateGroup) ----------

// A batch just got a maker's name on it from someone else.
export async function notifyJob(groupId: string, by: string | null) {
  if (!vapidKeys()) return;
  const [batch] = await db.select().from(partGroups).where(eq(partGroups.id, groupId));
  if (!batch?.madeBy || !batch.machine) return;
  const to = (await db.select({ id: members.id }).from(members).where(eq(members.name, batch.madeBy))).map((m) => m.id).filter((id) => id !== by);
  const claimed = await claim("job", to.map((id) => `job:${groupId}:${id}`));
  if (claimed.size) await send({ kind: "job", to: to.filter((id) => claimed.has(`job:${groupId}:${id}`)), except: by }, jobMessage(batch.robotId, batch.machine, groupId, batch.name));
}

// ---------- CAD comments (tickComments, setCommentStatus) ----------

// Comments just set To check: mentors are asked to approve them.
export async function notifyCommentsToCheck(ids: string[], by: string | null) {
  if (!ids.length || !vapidKeys()) return;
  const rows = await db
    .select({ id: reviewComments.id, robotId: reviewComments.robotId, systemId: reviewComments.systemId, doneAt: reviewComments.doneAt, robot: robots.name, system: systems.name })
    .from(reviewComments)
    .innerJoin(robots, eq(robots.id, reviewComments.robotId))
    .leftJoin(systems, eq(systems.id, reviewComments.systemId))
    .where(and(inArray(reviewComments.id, ids), eq(reviewComments.state, "to_check"), isNotNull(reviewComments.doneAt)));
  const key = (r: (typeof rows)[number]) => `check:${r.id}:${r.doneAt!.getTime()}`;
  const claimed = await claim("comments", rows.map(key));
  const byRobot = new Map<string, typeof rows>();
  for (const r of rows) if (claimed.has(key(r))) byRobot.set(r.robotId, [...(byRobot.get(r.robotId) ?? []), r]);
  for (const [robotId, list] of byRobot) {
    const systemIds = new Set(list.map((r) => r.systemId));
    const one = systemIds.size === 1 ? list[0] : null;
    const place = one?.system ?? list[0].robot;
    await send({ kind: "comments", except: by }, commentsMessage(robotId, one?.systemId ?? null, place, list.length));
  }
}

// ---------- Join requests (resolveMembership) ----------

// A new join request, still waiting: admins are told who, never their email (a Google account with
// no name carries its email as the name).
export async function notifyJoinRequest(userId: string, name: string) {
  if (!vapidKeys()) return;
  const waiting = await db.select({ userId: joinRequests.userId }).from(joinRequests).where(eq(joinRequests.status, "pending"));
  if (!waiting.some((r) => r.userId === userId)) return;
  if (!(await claim("join", [`join:${userId}`])).size) return;
  const shown = name.trim();
  await send({ kind: "join" }, joinMessage(shown && !shown.includes("@") ? shown : null, waiting.length));
}

// ---------- Robot issues (lib/issues/issues.ts) ----------

// "given": its owner is told. "new": the members of its system.
export async function notifyIssue(why: "new" | "given", id: string, by: string | null) {
  if (!vapidKeys()) return;
  const [row] = await db
    .select({ issue: robotIssues, robot: robots.name, system: systems.name })
    .from(robotIssues)
    .innerJoin(robots, eq(robots.id, robotIssues.robotId))
    .leftJoin(systems, eq(systems.id, robotIssues.systemId))
    .where(eq(robotIssues.id, id));
  if (!row) return;
  const { issue } = row;
  const to = why === "given" ? (issue.ownerId ? [issue.ownerId] : []) : issue.systemId ? (await db.select({ id: members.id }).from(members).where(eq(members.systemId, issue.systemId))).map((m) => m.id) : [];
  if (!to.length) return;
  // Given back and forth within a minute tells each owner once.
  const key = why === "new" ? `issue:new:${id}` : `issue:given:${id}:${issue.ownerId}:${Math.floor(Date.now() / 60_000)}`;
  if (!(await claim("issues", [key])).size) return;
  await send({ kind: "issues", to, except: by }, issueMessage(issue, why, issue.partName ?? row.system ?? row.robot));
}

// After the answer went out; the helpers above never throw into a save.
export function pushPartEventsLater(events: PartEvent[], by: string | null) {
  if (events.length && vapidKeys()) void afterResponse(() => notifyPartEvents(events, by));
}
export function pushJobLater(groupId: string, by: string | null) {
  if (vapidKeys()) void afterResponse(() => notifyJob(groupId, by));
}
export function pushCommentsLater(ids: string[], by: string | null) {
  if (ids.length && vapidKeys()) void afterResponse(() => notifyCommentsToCheck(ids, by));
}

// Part of signing in, so whatever goes wrong here is only logged.
export function pushJoinRequestLater(userId: string, name: string) {
  afterResponse(() => notifyJoinRequest(userId, name)).catch((err) => console.error("push join request failed", err));
}

export function pushIssueLater(why: "new" | "given", id: string, by: string | null) {
  if (vapidKeys()) void afterResponse(() => notifyIssue(why, id, by));
}

// ---------- Daily (keep-alive) ----------

// Days from `from` to `to` (YYYY-MM-DD).
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

// Lends (out or in) past their return date with something not back: each told once per return
// date (a new date set on the lend is a new reminder).
async function overdueLends(today: string) {
  const open = db.select({ id: lendItems.lendId }).from(lendItems).where(isNull(lendItems.returnedAt));
  const late = await db
    .select({ id: lends.id, team: lends.team, direction: lends.direction, returnBy: lends.returnBy })
    .from(lends)
    .where(and(isNotNull(lends.returnBy), lt(lends.returnBy, today), inArray(lends.id, open)));
  const key = (l: (typeof late)[number]) => `lend:${l.id}:${l.returnBy}`;
  const claimed = await claim("lends", late.map(key));
  let sent = 0;
  for (const l of late) {
    if (!claimed.has(key(l))) continue;
    await send({ kind: "lends" }, lendMessage(l, daysBetween(l.returnBy!, today)));
    sent++;
  }
  return sent;
}

// The year's Onshape calls passed 75 % or 90 %: admins are told once per line per year; only the
// highest line just passed is sent (a jump past both says 90 %).
async function onshapeLow(today: string) {
  const { yearCalls } = await import("@/lib/onshape/client");
  const used = await yearCalls();
  const reached = ONSHAPE_WARN_AT.filter((share) => used >= YEARLY_CALLS * share);
  if (!reached.length) return 0;
  const year = allowanceYearStart(today);
  const key = (share: number) => `onshape:${year}:${Math.round(share * 100)}`;
  const claimed = await claim("onshape", reached.map(key));
  const top = [...reached].reverse().find((share) => claimed.has(key(share)));
  if (top == null) return 0;
  await send({ kind: "onshape" }, onshapeMessage(Math.round(top * 100), Math.max(0, YEARLY_CALLS - used)));
  return 1;
}

// From the daily keep-alive: overdue lends, the Onshape year, and forgetting old sent keys.
export async function pushDaily(now = new Date()) {
  const pruned = await db
    .delete(pushSent)
    .where(lt(pushSent.sentAt, new Date(now.getTime() - SENT_KEEP_DAYS * DAY_MS)))
    .then((r) => r.rowCount ?? 0);
  if (!vapidKeys()) return { pruned, lends: 0, onshape: 0 };
  const today = now.toISOString().slice(0, 10);
  return { pruned, lends: await overdueLends(today), onshape: await onshapeLow(today) };
}
