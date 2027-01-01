import "server-only";
import { and, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { BEFORE_IN_ROUTE, COTS_IN_ROUTE } from "@/config/cots";
import { areaOfMachine } from "@/config/machines";
import { allowanceYearStart, YEARLY_CALLS } from "@/config/onshapeBudget";
import { ONSHAPE_WARN_AT, SENT_KEEP_DAYS, SENT_WINDOW_MS, type PushKind } from "@/config/push";
import { fabStage, partCut } from "@/lib/fab";
import { waitingAtMachines } from "@/lib/fab/machineWork";
import { reportError } from "@/lib/health/appErrors";
import { afterResponse } from "@/lib/later";
import { fabChanged } from "@/lib/versions/release";
import { boughtParts, inOrders } from "@/lib/parts/onOrder";
import { orderStatus } from "@/lib/status";
import { TEAM_ZONE } from "@/lib/dates";
import { arrivedMessage, batchMessage, commentGivenMessage, commentsMessage, fabChangedMessage, failedMessage, issueMessage, joinMessage, lateMessage, lendMessage, machinesMessage, onshapeMessage, orderMessage, qaMessage } from "./messages";
import type { PartEvent } from "./partEvents";
import { sendPush, type PushMessage, type PushTarget } from "./send";
import { vapidKeys } from "./vapid";
import { imageUrl } from "@/lib/storage/r2";

// The events that send notifications (plan/web-push.md). Each event has a key; a key is claimed
// before anything is sent, so the same thing never goes out twice (two paths, an undo / redo).

const { pushSent, parts, systems, robots, members, reviewComments, lends, lendItems, joinRequests, robotIssues, partGroups, groupMembers } = schema;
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
    await reportError("Notifications failed to send", err);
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

  const spares = events.filter((e) => e.kind === "spare").map((e) => e.partId);
  if (spares.length) await notifySparesIn(spares, by);

  const qa = events.filter((e) => e.kind === "qa");
  const qaClaimed = await claim("qa", qa.map((e) => `qa:${e.partId}`));
  // Its own system's members are told; everyone who does QA only when that reached nobody
  // (Harel, 2026-12-29): dozens a day to the whole CAD Team taught people to turn it off.
  const fresh = qa.filter((e) => qaClaimed.has(`qa:${e.partId}`) && robotOf(e));
  const crew = fresh.length && systemIds.length ? await db.select({ id: members.id, systemId: members.systemId }).from(members).where(inArray(members.systemId, systemIds)) : [];
  const ownQa = new Map<string, string[]>();
  for (const e of fresh) if (e.systemId) ownQa.set(e.systemId, [...(ownQa.get(e.systemId) ?? []), e.name]);
  const forAll = new Map<string, string[]>();
  const toAll = (robot: string, names: string[]) => forAll.set(robot, [...(forAll.get(robot) ?? []), ...names]);
  for (const e of fresh) if (!e.systemId) toAll(robotOf(e)!, [e.name]);
  for (const [systemId, names] of ownQa) {
    const robot = systemOf.get(systemId)!.robotId;
    const to = crew.filter((m) => m.systemId === systemId && m.id !== by).map((m) => m.id);
    const told = to.length ? await send({ kind: "qa", to, except: by }, qaMessage(robot, names, systemId)) : undefined;
    if (!told?.sent) toAll(robot, names);
  }
  for (const [robot, names] of forAll) await send({ kind: "qa", except: by }, qaMessage(robot, names));

  // Bought parts released to order: whoever orders, in one notification for the whole save.
  const order = events.filter((e) => e.kind === "order");
  const orderClaimed = await claim("order", order.map((e) => `order:${e.partId}`));
  const toOrder = order.filter((e) => orderClaimed.has(`order:${e.partId}`)).map((e) => e.name);
  if (toOrder.length) await send({ kind: "order", except: by }, orderMessage(toOrder));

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

// ---------- A failed QA (submitQa) ----------

// `makers`: member names, as batches keep them. `id`: the QA's own, so a failure is told once.
export type QaFail = { id: string; partId: string; makers: string[]; failed: number; of: number; why: string; photo?: string | null };

// Whoever made the part hears that it didn't pass, and why (Harel, 2026-12-29).
export async function notifyQaFailed(fail: QaFail, by: string | null) {
  if (!fail.makers.length || !vapidKeys()) return;
  const to = (await db.select({ id: members.id }).from(members).where(inArray(members.name, fail.makers))).map((m) => m.id);
  if (!to.length) return;
  const [part] = await db
    .select({ id: parts.id, display: parts.displayName, onshape: parts.onshapeName, systemId: parts.systemId, robotId: sql<string | null>`coalesce(${systems.robotId}, ${parts.robotId})` })
    .from(parts)
    .leftJoin(systems, eq(systems.id, parts.systemId))
    .where(eq(parts.id, fail.partId));
  if (!part?.robotId || !(await claim("failed", [`failed:${fail.id}`])).size) return;
  // The checker's photo shows in the notification where the phone shows pictures (Android).
  const image = fail.photo ? await imageUrl(fail.photo) : null;
  await send({ kind: "failed", to, except: by }, { ...failedMessage({ ...part, robotId: part.robotId, name: part.display ?? part.onshape ?? "A part" }, fail.failed, fail.of, fail.why), ...(image && { image }) });
}

// ---------- A part being made changed in CAD (commitDraft) ----------

// Parts a BOM commit changed: those now showing the red Changed tag (fabChanged: shape or amount
// differs from what was released) while still on Shop Fab, in a batch someone is making, are told
// to that batch's maker. Each new shape and amount once (the key holds them).
export async function notifyFabChanged(partIds: string[], by: string | null) {
  if (!partIds.length || !vapidKeys()) return;
  const rows = await db
    .select({ part: parts, robotId: systems.robotId, machine: partGroups.machine, madeBy: partGroups.madeBy })
    .from(parts)
    .innerJoin(systems, eq(systems.id, parts.systemId))
    .innerJoin(groupMembers, eq(groupMembers.partId, parts.id))
    .innerJoin(partGroups, eq(partGroups.id, groupMembers.groupId))
    .where(and(inArray(parts.id, [...new Set(partIds)]), isNull(parts.removedFromCadAt), isNotNull(partGroups.madeBy)));
  // Shop Fab batches only (a factory's or printer's pack has its own page), parts not made yet.
  const hit = rows.filter((r) => !areaOfMachine(r.machine) && fabChanged(r.part) && fabStage(r.part) !== null);
  if (!hit.length) return;
  const key = (r: (typeof hit)[number]) => `changed:${r.part.id}:${r.part.shapeSig ?? "-"}:${r.part.quantity}:${r.madeBy}`;
  const claimed = await claim("changed", hit.map(key));
  // By maker and robot: one notification each, naming the parts.
  const byMaker = new Map<string, { maker: string; robotId: string; names: Set<string> }>();
  for (const r of hit) {
    if (!claimed.has(key(r))) continue;
    const k = `${r.madeBy}|${r.robotId}`;
    const entry = byMaker.get(k) ?? { maker: r.madeBy!, robotId: r.robotId, names: new Set<string>() };
    entry.names.add(r.part.displayName ?? r.part.onshapeName ?? "A part");
    byMaker.set(k, entry);
  }
  if (!byMaker.size) return;
  // Batches keep their maker by name.
  const people = await db.select({ id: members.id, name: members.name }).from(members).where(inArray(members.name, [...new Set([...byMaker.values()].map((e) => e.maker))]));
  for (const { maker, robotId, names } of byMaker.values()) {
    const to = people.filter((m) => m.name === maker).map((m) => m.id);
    if (to.length) await send({ kind: "changed", to, except: by }, fabChangedMessage(robotId, [...names]));
  }
}

// ---------- A batch given to somebody (createFabBatch, updateGroup) ----------

// Shop Fab batches that just got a maker: that member is told, unless they picked themselves (Harel,
// 2026-12-31). Once per batch and person, and only while it's still theirs with work left on it (a name
// put on a finished batch is for the record). All of one robot's, in one notification.
export async function notifyBatchesGiven(ids: string[], by: string | null) {
  if (!ids.length || !vapidKeys()) return;
  const groups = (await db.select({ id: partGroups.id, robotId: partGroups.robotId, machine: partGroups.machine, madeBy: partGroups.madeBy }).from(partGroups).where(and(inArray(partGroups.id, ids), isNotNull(partGroups.madeBy)))).filter((g) => g.machine && !areaOfMachine(g.machine));
  if (!groups.length) return;
  const [people, inside] = await Promise.all([
    // Batches keep their maker by name.
    db.select({ id: members.id, name: members.name }).from(members).where(inArray(members.name, [...new Set(groups.map((g) => g.madeBy!))])),
    db
      .select({ groupId: groupMembers.groupId, part: parts })
      .from(groupMembers)
      .innerJoin(parts, eq(parts.id, groupMembers.partId))
      .where(and(inArray(groupMembers.groupId, groups.map((g) => g.id)), isNull(parts.removedFromCadAt))),
  ]);
  const work = groups
    .map((g) => ({ id: g.id, robotId: g.robotId, madeBy: g.madeBy, machine: g.machine!, parts: inside.filter((m) => m.groupId === g.id && partCut(m.part, g.machine!) !== "cut").length }))
    .filter((g) => g.parts > 0);
  for (const person of people) {
    if (person.id === by) continue;
    const theirs = work.filter((g) => g.madeBy === person.name);
    const claimed = await claim("batch", theirs.map((g) => `batch:${g.id}:${person.id}`));
    const fresh = theirs.filter((g) => claimed.has(`batch:${g.id}:${person.id}`));
    for (const robotId of new Set(fresh.map((g) => g.robotId))) await send({ kind: "batch", to: [person.id], except: by }, batchMessage(robotId, fresh.filter((g) => g.robotId === robotId)));
  }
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
  // Mentors only: everyone may have this kind on, for the comments given to them.
  const mentors = rows.length ? (await db.select({ id: members.id }).from(members).where(eq(members.isMentor, true))).map((m) => m.id) : [];
  const key = (r: (typeof rows)[number]) => `check:${r.id}:${r.doneAt!.getTime()}`;
  const claimed = await claim("comments", rows.map(key));
  const byRobot = new Map<string, typeof rows>();
  for (const r of rows) if (claimed.has(key(r))) byRobot.set(r.robotId, [...(byRobot.get(r.robotId) ?? []), r]);
  for (const [robotId, list] of byRobot) {
    const systemIds = new Set(list.map((r) => r.systemId));
    const one = systemIds.size === 1 ? list[0] : null;
    const place = one?.system ?? list[0].robot;
    await send({ kind: "comments", to: mentors, except: by }, commentsMessage(robotId, one?.systemId ?? null, place, list.length));
  }
}

// A comment given to somebody: they're told. Back and forth within a minute tells each once, as with issues.
export async function notifyCommentGiven(id: string, by: string | null) {
  if (!vapidKeys()) return;
  const [c] = await db
    .select({ to: reviewComments.assignedTo, body: reviewComments.body, part: reviewComments.partName, robotId: reviewComments.robotId, systemId: reviewComments.systemId, robot: robots.name, system: systems.name })
    .from(reviewComments)
    .innerJoin(robots, eq(robots.id, reviewComments.robotId))
    .leftJoin(systems, eq(systems.id, reviewComments.systemId))
    .where(eq(reviewComments.id, id));
  if (!c?.to || c.to === by) return;
  if (!(await claim("comments", [`comment:given:${id}:${c.to}:${Math.floor(Date.now() / 60_000)}`])).size) return;
  await send({ kind: "comments", to: [c.to], except: by }, commentGivenMessage({ id, robotId: c.robotId, systemId: c.systemId, body: c.body }, c.part ?? c.system ?? c.robot));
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

// "given": its owner is told. "new": the members of its system; on the wiring or the whole robot, which
// no member is on, the admins (it reached nobody before 2027-01-01).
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
  const to = why === "given" ? (issue.ownerId ? [issue.ownerId] : []) : (await db.select({ id: members.id }).from(members).where(issue.systemId ? eq(members.systemId, issue.systemId) : eq(members.isAdmin, true))).map((m) => m.id);
  if (!to.length) return;
  // Given back and forth within a minute tells each owner once.
  const key = why === "new" ? `issue:new:${id}` : `issue:given:${id}:${issue.ownerId}:${Math.floor(Date.now() / 60_000)}`;
  if (!(await claim("issues", [key])).size) return;
  await send({ kind: "issues", to, except: by }, issueMessage(issue, why, issue.partName ?? row.system ?? row.robot));
}

// The new part made for a broken robot is in stock: whoever has the job (or reported it) can put it in.
async function notifySparesIn(partIds: string[], by: string | null) {
  const rows = await db
    .select({ issue: robotIssues, robot: robots.name, system: systems.name })
    .from(robotIssues)
    .innerJoin(robots, eq(robots.id, robotIssues.robotId))
    .leftJoin(systems, eq(systems.id, robotIssues.systemId))
    .where(and(inArray(robotIssues.fixPartId, partIds), eq(robotIssues.fix, "make"), inArray(robotIssues.state, ["open", "on_it"])));
  const claimed = await claim("issues", rows.map((r) => `issue:spare:${r.issue.id}:${r.issue.fixPartId}`));
  for (const { issue, robot, system } of rows) {
    const to = issue.ownerId ?? issue.reportedBy;
    if (to && claimed.has(`issue:spare:${issue.id}:${issue.fixPartId}`)) await send({ kind: "issues", to: [to], except: by }, issueMessage(issue, "spare", issue.partName ?? system ?? robot));
  }
}

// After the answer went out; the helpers above never throw into a save.
export function pushPartEventsLater(events: PartEvent[], by: string | null) {
  if (events.length && vapidKeys()) void afterResponse(() => notifyPartEvents(events, by));
}
export function pushQaFailedLater(fail: QaFail, by: string | null) {
  if (fail.makers.length && vapidKeys()) void afterResponse(() => notifyQaFailed(fail, by));
}
export function pushFabChangedLater(partIds: string[], by: string | null) {
  if (partIds.length && vapidKeys()) void afterResponse(() => notifyFabChanged(partIds, by));
}
export function pushBatchesGivenLater(ids: string[], by: string | null) {
  if (ids.length && vapidKeys()) void afterResponse(() => notifyBatchesGiven(ids, by));
}
export function pushCommentsLater(ids: string[], by: string | null) {
  if (ids.length && vapidKeys()) void afterResponse(() => notifyCommentsToCheck(ids, by));
}
export function pushCommentGivenLater(id: string, by: string | null) {
  if (vapidKeys()) void afterResponse(() => notifyCommentGiven(id, by));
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

// Orders past their delivery date and still not here (to order or In Route, as the Order List's red
// date says: components/cots/overdue.ts), in one notification a day. The timer runs at 06:00 UTC,
// the same day in Israel.
async function lateOrders(today: string) {
  const rows = await db
    .select({ part: parts })
    .from(parts)
    .leftJoin(systems, eq(systems.id, parts.systemId))
    .leftJoin(robots, eq(robots.id, sql`coalesce(${systems.robotId}, ${parts.robotId})`))
    .where(and(inOrders(), isNotNull(parts.cotsDeliveryDate), lt(parts.cotsDeliveryDate, today), boughtParts(), or(isNull(robots.id), sql`${robots.folder} is distinct from 'old'`)));
  // (Not the Old folder, as robotNotOld says; written here so importing this file never touches the schema.)
  const waiting: string[] = [...BEFORE_IN_ROUTE, COTS_IN_ROUTE];
  const late = rows.filter((r) => waiting.includes(orderStatus(r.part)));
  if (!late.length || !(await claim("late", [`late:${today}`])).size) return 0;
  await send({ kind: "late" }, lateMessage(late.map((r) => r.part.displayName ?? r.part.onshapeName ?? "A part")));
  return 1;
}

// From the daily keep-alive: overdue lends, late orders, the Onshape year, and forgetting old sent keys.
export async function pushDaily(now = new Date()) {
  const pruned = await db
    .delete(pushSent)
    .where(lt(pushSent.sentAt, new Date(now.getTime() - SENT_KEEP_DAYS * DAY_MS)))
    .then((r) => r.rowCount ?? 0);
  if (!vapidKeys()) return { pruned, lends: 0, late: 0, onshape: 0 };
  const today = now.toISOString().slice(0, 10);
  return { pruned, lends: await overdueLends(today), late: await lateOrders(today), onshape: await onshapeLow(today) };
}

// ---------- Every evening (the orbitparts-evening timer) ----------

const israelDay = new Intl.DateTimeFormat("en-CA", { timeZone: TEAM_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

// The parts waiting at each Build Team member's machines with nobody on them, one notification a
// person and evening, none when nothing waits (Harel, 2026-12-31). Only the projects open to them, and
// not the Old folder's.
export async function pushEvening(now = new Date()) {
  if (!vapidKeys()) return { machines: 0 };
  const people = await db
    .select({ id: members.id, isAdmin: members.isAdmin, machines: members.machines })
    .from(members)
    .where(and(eq(members.team, "build"), sql`cardinality(${members.machines}) > 0`));
  if (!people.length) return { machines: 0 };
  // Loaded here: both read the schema as they load, and part edits import this file.
  const [{ releasedQuantity }, { accessFor }] = await Promise.all([import("@/lib/parts/released"), import("@/lib/projectAccess")]);
  const notOld = sql`${robots.folder} is distinct from 'old'`;
  const [rows, batched] = await Promise.all([
    db
      .select({
        id: parts.id,
        robotId: systems.robotId,
        robot: robots.name,
        material: parts.material,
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
      })
      .from(parts)
      .innerJoin(systems, eq(systems.id, parts.systemId))
      .innerJoin(robots, eq(robots.id, systems.robotId))
      .where(and(isNull(parts.removedFromCadAt), isNotNull(parts.process1), notOld)),
    db
      .select({ id: partGroups.id, machine: partGroups.machine, madeBy: partGroups.madeBy, partId: groupMembers.partId })
      .from(partGroups)
      .innerJoin(robots, eq(robots.id, partGroups.robotId))
      .innerJoin(groupMembers, eq(groupMembers.groupId, partGroups.id))
      .where(and(isNotNull(partGroups.machine), notOld)),
  ]);
  const batches = new Map<string, { machine: string | null; madeBy: string | null; partIds: string[] }>();
  for (const b of batched) {
    const at = batches.get(b.id) ?? { machine: b.machine, madeBy: b.madeBy, partIds: [] };
    at.partIds.push(b.partId);
    batches.set(b.id, at);
  }
  const nameOf = new Map(rows.map((r) => [r.robotId, r.robot]));
  const work = waitingAtMachines(rows, [...batches.values()]).map((w) => ({ ...w, robot: nameOf.get(w.robotId)! }));
  if (!work.length) return { machines: 0 };
  const day = israelDay.format(now);
  let told = 0;
  for (const person of people) {
    const access = person.isAdmin ? null : await accessFor(person.id);
    const theirs = work.filter((w) => person.machines.includes(w.machine) && (!access || access.open.has(w.robotId)));
    if (!theirs.length || !(await claim("machines", [`machines:${day}:${person.id}`])).size) continue;
    if ((await send({ kind: "machines", to: [person.id] }, machinesMessage(theirs)))?.sent) told++;
  }
  return { machines: told };
}
