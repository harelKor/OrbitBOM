import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Mode } from "@/components/shell/mode";
import { statusDenied } from "@/components/shell/mode";
import { PRIORITIES } from "@/config/priorities";
import { branchRobotLabel } from "@/config/robotKinds";
import { db, schema } from "@/db";
import { inRobotOf } from "@/lib/assembly/inRobot";
import { lockBatches } from "@/lib/fab/batchTimes";
import type { Member } from "@/lib/auth";
import { usageOf } from "@/lib/data/inventory";
import { moveStock, undoMoves } from "@/lib/inventory/moves";
import { leftOnShelf } from "@/lib/inventory/takePlan";
import { partKey } from "@/lib/model/assembly";
import { baseCode } from "@/lib/naming/code";
import { applyEachPartChanges, applyPartChanges } from "@/lib/parts/apply";
import { cotsLinkDenied } from "@/lib/parts/cotsLink";
import { fabSetupDenied } from "@/lib/parts/fabSetup";
import { releaseCopy } from "@/lib/parts/spares";
import { matchOf } from "@/lib/pit/spares";
import { findTwin } from "@/lib/parts/twinSetup";
import { matchTwinParts } from "@/lib/parts/twins";
import { pushIssueLater } from "@/lib/push/events";
import { addComment } from "@/lib/reviews/comments";
import { areaOf, computeStatus, hasProgress, isDone } from "@/lib/status";
import { deleteToTrash } from "@/lib/trash";
import { brokeBefore, canCloseIssue, canDeleteIssue, canWorkIssue, closeProblem, hasIssues, NOT_PLAYING, type Closing, type During, type FixKind, type InPlace, type IssueAbout, type IssueKind, type IssueWho, type Taken } from "./rules";

// Every write of a robot issue (plan/robot-issues.md): the server actions come through here. The
// counts it moves go through the shared helpers, in one transaction with the issue. A broken part is
// never set to Reproduction: that would remake every copy when one of four broke.
export class IssueError extends Error {}

const { robotIssues, robots, systems, parts, inventoryItems, members, groupMembers } = schema;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Exec = Tx | typeof db;
type Issue = typeof robotIssues.$inferSelect;
type Part = typeof parts.$inferSelect;

export type NewIssue = {
  robotId: string;
  about: IssueAbout;
  kind: IssueKind;
  systemId: string | null;
  partId: string | null;
  what: string;
  photos: string[];
  quantity: number;
  during: During | null;
  event: string | null;
  match: string | null;
  fix: FixKind | null;
};

const whoOf = (member: Member, mode: Mode): IssueWho => ({ mode, memberId: member.id, isMentor: member.isMentor });
const TOP_PRIORITY = PRIORITIES[0];
const NO_TEAM = "Ask an admin to put you on a team (Build or CAD) to make changes.";
const nameOf = (p: Pick<Part, "displayName" | "onshapeName">) => p.displayName ?? p.onshapeName ?? "Part";
// A bought part goes by its inventory item's name, as on its card (partTitle; Harel, 2026-12-27).
export async function issuePartName(p: Part, exec: Exec = db) {
  if (p.classification !== "cots" || !p.inventoryItemId) return nameOf(p);
  const [item] = await exec.select({ name: inventoryItems.name }).from(inventoryItems).where(eq(inventoryItems.id, p.inventoryItemId));
  return item?.name ?? nameOf(p);
}
const must = (ok: boolean, why: string) => {
  if (!ok) throw new IssueError(why);
};

async function playingRobot(exec: Exec, robotId: string) {
  const [robot] = await exec.select().from(robots).where(eq(robots.id, robotId));
  if (!robot) throw new IssueError("That project is gone.");
  must(hasIssues(robot), NOT_PLAYING);
  return robot;
}

// The issue, locked, on a robot that's still playing.
async function lockIssue(tx: Tx, id: string): Promise<Issue> {
  const [issue] = await tx.select().from(robotIssues).where(eq(robotIssues.id, id)).for("update");
  if (!issue) throw new IssueError("That issue is gone.");
  await playingRobot(tx, issue.robotId);
  return issue;
}

// The part an issue names; a spare counts as its part.
async function ownerPart(exec: Exec, partId: string): Promise<{ part: Part; robotId: string } | null> {
  const [first] = await exec.select({ id: parts.id, spareOf: parts.spareOf }).from(parts).where(eq(parts.id, partId));
  if (!first) return null;
  const [row] = await exec
    .select({ part: parts, robotId: sql<string | null>`coalesce(${systems.robotId}, ${parts.robotId})` })
    .from(parts)
    .leftJoin(systems, eq(systems.id, parts.systemId))
    .where(eq(parts.id, first.spareOf ?? first.id));
  return row?.robotId ? { part: row.part, robotId: row.robotId } : null;
}
export const issuePart = (partId: string) => ownerPart(db, partId);

export const identOf = (p: Part) => ({
  partId: p.id,
  partKey: !p.isManual && p.sourceDid && p.sourceEid && p.onshapePartId ? partKey(p.sourceDid, p.sourceEid, p.onshapePartId) : null,
  partCode: baseCode(p.displayName) ?? baseCode(p.onshapeName) ?? baseCode(p.partNumber),
});

// ---------- What goes in its place ----------

// The part's spare copies that are done, each with its pieces not used yet. A new copy another issue
// is waiting for isn't a spare to take. `wrong`: made at another shape than the part on the robot (the
// Pit's own test), so it's shown and never taken: wrong-version spares came to DCMP 2026.
async function readySpares(exec: Exec, part: Pick<Part, "id" | "classification" | "releasedSnapshot">) {
  const waiting = exec
    .select({ id: robotIssues.fixPartId })
    .from(robotIssues)
    .where(and(eq(robotIssues.fix, "make"), sql`${robotIssues.taken} = '[]'::jsonb`, sql`${robotIssues.fixPartId} is not null`));
  const copies = await exec
    .select()
    .from(parts)
    .where(and(eq(parts.spareOf, part.id), isNull(parts.removedFromCadAt), sql`${parts.id} not in (${waiting})`))
    .orderBy(asc(parts.id));
  const wrong = (c: Part) => part.classification !== "cots" && matchOf(part.releasedSnapshot, c.releasedSnapshot) === "different";
  return copies.filter((c) => isDone(c)).flatMap((c) => (c.quantity > inRobotOf(c) ? [{ id: c.id, left: c.quantity - inRobotOf(c), wrong: wrong(c) }] : []));
}

// Why a new copy of the part can't be released by this mode, or null.
function makeDenied(part: Part, mode: Mode): string | null {
  const area = areaOf(part);
  const release = { status: "Released" };
  return (
    cotsLinkDenied(part, release) ??
    fabSetupDenied(part, release) ??
    statusDenied(mode, "Released", { cots: part.classification === "cots", factory: area === "factory", print: area === "print" })
  );
}

// How many of an item are really on the shelf: the count keeps the ones robots hold (2 of its 4 may be
// in the robot this broke in). Null for a PC station or a deleted item.
async function onShelf(exec: Exec, itemId: string) {
  const { items, usage } = await usageOf([itemId], exec);
  return items[0] && !items[0].station ? leftOnShelf({ inStock: items[0].inStock, usage: usage.get(itemId) }) : null;
}

// What there is to put in the part's place now.
export async function inPlaceOf(part: Part, mode: Mode, exec: Exec = db): Promise<InPlace> {
  const bought = part.classification === "cots";
  const [spares, shelf] = await Promise.all([
    readySpares(exec, part),
    // A made part's inventory item is its material: only a bought part comes off the shelf whole.
    bought && part.inventoryItemId ? onShelf(exec, part.inventoryItemId) : null,
  ]);
  const left = (wrong: boolean) => spares.reduce((n, s) => n + (s.wrong === wrong ? s.left : 0), 0);
  return { bought, spares: left(false), wrongSpares: left(true), shelf, makeDenied: makeDenied(part, mode) };
}

// The batches of every part a fix can touch (the part, its copies, what the issue took), locked
// before any of those parts, as every part edit does (fab/batchTimes.ts).
async function lockFixBatches(tx: Tx, partId: string | null, issue?: Issue) {
  const copies = partId ? await tx.select({ id: parts.id }).from(parts).where(eq(parts.spareOf, partId)) : [];
  const ids = [partId, issue?.partId, issue?.fixPartId, ...copies.map((c) => c.id), ...(issue?.taken ?? []).map((t) => t.partId)];
  await lockBatches(tx, [...new Set(ids.filter((id): id is string => !!id))]);
}

type FixSet = Pick<Issue, "fix" | "fixPartId" | "taken" | "outCount" | "fixBatch">;
const NO_FIX: FixSet = { fix: null, fixPartId: null, taken: [], outCount: 0, fixBatch: null };

// Does the chosen fix's counts and returns what the issue keeps of it.
async function takeFix(tx: Tx, part: Part, n: number, fix: FixKind | null, member: Member, mode: Mode): Promise<FixSet> {
  const ctx = { memberId: member.id, via: "ui" as const };
  if (fix === null || fix === "repair") return { ...NO_FIX, fix };
  // The part's row lock keeps two issues from both taking the last spare.
  const [locked] = await tx.select().from(parts).where(eq(parts.id, part.id)).for("update");
  if (!locked) throw new IssueError("That part is gone.");

  if (fix === "spare") {
    // A copy counted into the robot is a used spare (parts/spareCount.ts); the part's own status and
    // count stay: the spare fills its place.
    const taken: Taken[] = [];
    let left = n;
    for (const s of await readySpares(tx, locked)) {
      if (s.wrong) continue;
      const count = Math.min(s.left, left);
      if (count > 0) taken.push({ partId: s.id, count });
      left -= count;
    }
    must(left <= 0, "There aren't enough finished spares any more.");
    await applyEachPartChanges(taken.map((t) => ({ id: t.partId, changes: { add: { inRobot: t.count } } })), { ...ctx, tx });
    return { ...NO_FIX, fix, taken };
  }
  if (fix === "shelf") {
    must(locked.classification === "cots" && !!locked.inventoryItemId, "This part isn't on the shelf.");
    must(((await onShelf(tx, locked.inventoryItemId!)) ?? 0) >= n, "There aren't enough on the shelf any more.");
    const batchId = randomUUID();
    const moved = await moveStock(tx, { itemId: locked.inventoryItemId!, delta: -n, reason: "broke", partId: part.id }, { ...ctx, batchId });
    must(!!moved && moved.from - moved.to >= n, "There aren't enough on the shelf any more.");
    return { ...NO_FIX, fix, fixBatch: batchId };
  }
  const denied = makeDenied(locked, mode);
  if (denied) throw new IssueError(denied);
  // First in the shop's queue: the robot waits for it (Harel, 2027-01-01).
  const { spareId } = await releaseCopy(tx, { ...locked, priority: TOP_PRIORITY }, n, member.id);
  // The robot misses those copies until the new ones are in: Assembly shows 3/4 in.
  const outCount = isDone(locked) ? Math.min(inRobotOf(locked), n) : 0;
  if (outCount) await applyPartChanges([part.id], { add: { inRobot: -outCount } }, { ...ctx, tx });
  return { ...NO_FIX, fix, fixPartId: spareId, outCount };
}

// Puts back everything the issue's fix took. A new copy nobody started goes to Recently deleted; one
// already being made stays, as a spare.
async function undoFix(tx: Tx, issue: Issue, memberId: string) {
  const ctx = { memberId, via: "ui" as const };
  const edits = issue.taken.map((t) => ({ id: t.partId, changes: { add: { inRobot: -t.count } } }));
  if (edits.length) await applyEachPartChanges(edits, { ...ctx, tx });
  if (issue.outCount && issue.partId) await applyPartChanges([issue.partId], { add: { inRobot: issue.outCount } }, { ...ctx, tx });
  if (issue.fixBatch) await undoMoves(tx, issue.fixBatch, { ...ctx, batchId: randomUUID() });
  if (issue.fix !== "make" || !issue.fixPartId || issue.taken.length) return;
  const [copy] = await tx.select().from(parts).where(eq(parts.id, issue.fixPartId)).for("update");
  if (!copy || computeStatus(copy) !== "Released" || hasProgress(copy)) return;
  const [batched] = await tx.select({ id: groupMembers.partId }).from(groupMembers).where(eq(groupMembers.partId, copy.id)).limit(1);
  if (!batched) await deleteToTrash(tx, { kind: "part", label: nameOf(copy), root: parts, where: eq(parts.id, copy.id), memberId });
}

// ---------- Opening ----------

export async function createIssue(member: Member, mode: Mode, input: NewIssue): Promise<{ id: string }> {
  must(canWorkIssue({ mode }), NO_TEAM);
  const what = input.what.trim();
  must(!!what || input.photos.length > 0, "Add a photo or write what happened.");
  const id = await db.transaction(async (tx) => {
    await playingRobot(tx, input.robotId);
    const found = input.partId ? await ownerPart(tx, input.partId) : null;
    if (input.about === "part") must(!!found && found.robotId === input.robotId, "That part is gone.");
    const part = input.about === "part" ? found!.part : null;
    const systemId = part ? part.systemId : input.about === "robot" ? null : input.systemId;
    if (!part && systemId) {
      const [system] = await tx.select({ robotId: systems.robotId }).from(systems).where(eq(systems.id, systemId));
      must(system?.robotId === input.robotId, "That system is gone.");
    }
    must(input.about !== "system" || !!systemId, "Pick the system.");
    const broke = input.kind === "broke";
    const quantity = part && broke ? Math.min(input.quantity, Math.max(part.quantity, 1)) : 1;
    if (part && broke) await lockFixBatches(tx, part.id);
    const fix = part && broke ? await takeFix(tx, part, quantity, input.fix, member, mode) : NO_FIX;
    const [row] = await tx
      .insert(robotIssues)
      .values({
        robotId: input.robotId,
        about: input.about,
        kind: input.kind,
        systemId,
        ...(part && { ...identOf(part), partName: await issuePartName(part, tx) }),
        what,
        photos: input.photos,
        quantity,
        during: input.during,
        event: input.event?.trim() || null,
        match: input.match?.trim() || null,
        reportedBy: member.id,
        ...fix,
      })
      .returning({ id: robotIssues.id });
    return row.id;
  });
  pushIssueLater("new", id, member.id);
  return { id };
}

// ---------- The job ----------

// Takes it, gives it to a member, or leaves it with nobody (null).
export async function setIssueOwner(member: Member, mode: Mode, id: string, ownerId: string | null) {
  must(canWorkIssue({ mode }), NO_TEAM);
  const given = await db.transaction(async (tx) => {
    const issue = await lockIssue(tx, id);
    must(issue.state === "open" || issue.state === "on_it", "It's fixed already.");
    if (ownerId) {
      const [owner] = await tx.select({ id: members.id }).from(members).where(eq(members.id, ownerId));
      must(!!owner, "That member is gone.");
    }
    if (issue.ownerId === ownerId) return false;
    await tx.update(robotIssues).set({ ownerId, state: ownerId ? "on_it" : "open" }).where(eq(robotIssues.id, id));
    return true;
  });
  if (given && ownerId && ownerId !== member.id) pushIssueLater("given", id, member.id);
}

// Another choice of what goes in its place: the earlier one's counts go back first.
export async function setIssueFix(member: Member, mode: Mode, id: string, fix: FixKind | null) {
  must(canWorkIssue({ mode }), NO_TEAM);
  await db.transaction(async (tx) => {
    const issue = await lockIssue(tx, id);
    must(issue.state === "open" || issue.state === "on_it", "It's fixed already.");
    must(issue.about === "part" && issue.kind === "broke", "Only a broken part has something put in its place.");
    if (issue.fix === fix) return;
    const found = issue.partId ? await ownerPart(tx, issue.partId) : null;
    if (!found) throw new IssueError("That part is gone.");
    await lockFixBatches(tx, found.part.id, issue);
    await undoFix(tx, issue, member.id);
    await tx.update(robotIssues).set(NO_FIX).where(eq(robotIssues.id, id));
    await tx.update(robotIssues).set(await takeFix(tx, found.part, issue.quantity, fix, member, mode)).where(eq(robotIssues.id, id));
  });
}

// The robot works again. With a new copy made for it, this is "It's in the robot": the copy must be
// in stock, and both counts are put right.
export async function markIssueFixed(member: Member, mode: Mode, id: string) {
  must(canWorkIssue({ mode }), NO_TEAM);
  await db.transaction(async (tx) => {
    const issue = await lockIssue(tx, id);
    must(issue.state === "open" || issue.state === "on_it", "It's fixed already.");
    // Nothing picked would leave a used spare counted as ready. A part deleted since can't be asked about.
    must(issue.about !== "part" || issue.kind !== "broke" || issue.fix !== null || !issue.partId, "Say what went in its place first.");
    const set: Partial<Issue> = { state: "fixed", fixedBy: member.id, fixedAt: new Date(), ownerId: issue.ownerId ?? member.id };
    if (issue.fix === "make" && issue.fixPartId && !issue.taken.length) {
      await lockFixBatches(tx, issue.partId, issue);
      const [copy] = await tx.select().from(parts).where(eq(parts.id, issue.fixPartId)).for("update");
      must(!copy || isDone(copy), "The new one isn't in stock yet. Pick something else in its place if you fixed it another way.");
      const edits = [
        ...(copy ? [{ id: copy.id, changes: { add: { inRobot: issue.quantity } } }] : []),
        ...(issue.outCount && issue.partId ? [{ id: issue.partId, changes: { add: { inRobot: issue.outCount } } }] : []),
      ];
      if (edits.length) await applyEachPartChanges(edits, { memberId: member.id, via: "ui", tx });
      Object.assign(set, { outCount: 0, taken: copy ? [{ partId: copy.id, count: issue.quantity }] : [] });
    }
    await tx.update(robotIssues).set(set).where(eq(robotIssues.id, id));
  });
}

// Why it broke and what we change: the only way to Closed.
export async function closeIssue(member: Member, mode: Mode, id: string, c: Closing) {
  must(canCloseIssue(whoOf(member, mode)), "Only the CAD Team, a mentor or an admin closes an issue.");
  await db.transaction(async (tx) => {
    const issue = await lockIssue(tx, id);
    must(issue.state === "fixed", issue.state === "closed" ? "It's closed already." : "Mark it Fixed first.");
    const problem = closeProblem(issue.kind, c);
    if (problem) throw new IssueError(problem);
    await tx
      .update(robotIssues)
      .set({ state: "closed", closedBy: member.id, closedAt: new Date(), causeKind: issue.kind === "broke" ? c.causeKind : null, cause: c.cause.trim() || null, change: c.change, lesson: c.lesson.trim() || null })
      .where(eq(robotIssues.id, id));
  });
  if (c.change === "stronger") await makeStronger(member, mode, id);
}

// Back one step: a closed one to Fixed (those who close), a fixed one to its owner. Its cause and its
// counts stay as they are.
export async function reopenIssue(member: Member, mode: Mode, id: string) {
  const who = whoOf(member, mode);
  must(canWorkIssue(who) || canCloseIssue(who), NO_TEAM);
  await db.transaction(async (tx) => {
    const issue = await lockIssue(tx, id);
    if (issue.state === "closed") {
      must(canCloseIssue(who), "Only the CAD Team, a mentor or an admin reopens a closed issue.");
      await tx.update(robotIssues).set({ state: "fixed", closedBy: null, closedAt: null }).where(eq(robotIssues.id, id));
    } else if (issue.state === "fixed") {
      await tx.update(robotIssues).set({ state: issue.ownerId ? "on_it" : "open", fixedBy: null, fixedAt: null }).where(eq(robotIssues.id, id));
    }
  });
}

// To Recently deleted, with what its fix took put back.
export async function deleteIssue(member: Member, mode: Mode, id: string) {
  await db.transaction(async (tx) => {
    const issue = await lockIssue(tx, id);
    must(canDeleteIssue(whoOf(member, mode), issue), "Only an admin, or who reported it while nobody has it, deletes an issue.");
    await lockFixBatches(tx, issue.partId, issue);
    await undoFix(tx, issue, member.id);
    // Brought back later, it holds none of those counts any more.
    await tx.update(robotIssues).set(NO_FIX).where(eq(robotIssues.id, id));
    const label = [issue.partName, issue.what].filter(Boolean).join(": ").slice(0, 120) || "Robot issue";
    await deleteToTrash(tx, { kind: "issue", label, root: robotIssues, where: eq(robotIssues.id, id), memberId: member.id, fileKeys: issue.photos });
  });
}

// ---------- Make it stronger, and the other robot ----------

const timesBroke = async (issue: Issue) => {
  const rows = await db.select({ id: robotIssues.id, kind: robotIssues.kind, partId: robotIssues.partId, partKey: robotIssues.partKey, partCode: robotIssues.partCode }).from(robotIssues).where(eq(robotIssues.kind, "broke"));
  return brokeBefore(issue, rows).length;
};

// A CAD comment on the part, in the normal comment flow; one per issue.
export async function makeStronger(member: Member, mode: Mode, id: string) {
  must(canWorkIssue({ mode }) || canCloseIssue(whoOf(member, mode)), NO_TEAM);
  const [issue] = await db.select().from(robotIssues).where(eq(robotIssues.id, id));
  if (!issue) throw new IssueError("That issue is gone.");
  await playingRobot(db, issue.robotId);
  if (issue.commentId) return;
  const n = issue.partId ? await timesBroke(issue) : 0;
  const body = [
    // A part with no 3D key can't be tagged on the comment, so its name goes in the text.
    `Make it stronger${issue.partName && !issue.partKey ? `: ${issue.partName}` : ""}.`,
    n > 1 ? `Broke ${n} times.` : null,
    issue.what,
    issue.cause && `Why: ${issue.cause}`,
    issue.lesson,
  ];
  const comment = await addComment(member, { robotId: issue.robotId, systemId: issue.systemId, body: body.filter(Boolean).join("\n").slice(0, 2000), partKey: issue.partKey, partName: issue.partName });
  await db.update(robotIssues).set({ commentId: comment.id }).where(and(eq(robotIssues.id, id), isNull(robotIssues.commentId)));
}

export type OtherRobot = { robotId: string; label: string; systemId: string; partId: string | null };

// The same part on the other robot (Robot A ↔ Robot B, the same Onshape document on another branch),
// when that robot is playing too: before that its issues don't show.
export async function otherRobotOf(issue: Pick<Issue, "systemId" | "partId">): Promise<OtherRobot | null> {
  if (!issue.systemId) return null;
  const twin = await findTwin(issue.systemId);
  if (!twin) return null;
  const [system] = await db.select({ robot: robots }).from(systems).innerJoin(robots, eq(robots.id, systems.robotId)).where(eq(systems.id, twin.systemId));
  if (!system || !hasIssues(system.robot)) return null;
  let partId: string | null = null;
  if (issue.partId) {
    const rows = await db.select().from(parts).where(inArray(parts.systemId, [issue.systemId, twin.systemId]));
    // The whole system is matched, so a part made again pairs with the right one of its look-alikes.
    const m = matchTwinParts(rows.filter((r) => r.systemId === issue.systemId), rows.filter((r) => r.systemId === twin.systemId));
    partId = [...m.unchanged, ...m.changed].find((p) => p.partId === issue.partId)?.twinId ?? null;
  }
  return { robotId: system.robot.id, label: twin.label, systemId: twin.systemId, partId };
}

// "Fix on Robot A too": a linked issue there. Nothing broke on it, so it takes no spare and doesn't
// count as a breakage.
export async function fixOnOther(member: Member, mode: Mode, id: string): Promise<{ id: string; robotId: string }> {
  must(canWorkIssue({ mode }), NO_TEAM);
  const [issue] = await db.select().from(robotIssues).where(eq(robotIssues.id, id));
  if (!issue) throw new IssueError("That issue is gone.");
  const here = await playingRobot(db, issue.robotId);
  const other = await otherRobotOf(issue);
  if (!other) throw new IssueError("The other robot isn't playing, or doesn't have this system.");
  const [made] = await db.select({ id: robotIssues.id, robotId: robotIssues.robotId }).from(robotIssues).where(eq(robotIssues.fromIssueId, id));
  if (made) return made;
  const what = [`${issue.kind === "broke" ? "Broke" : "Changed"} on ${branchRobotLabel(here.kind) ?? here.name}`, issue.what, issue.lesson].filter(Boolean).join(": ").slice(0, 1000);
  const { id: newId } = await createIssue(member, mode, {
    robotId: other.robotId,
    about: other.partId ? "part" : issue.about === "part" ? "system" : issue.about,
    kind: "change",
    systemId: other.systemId,
    partId: other.partId,
    what: !other.partId && issue.partName ? `${issue.partName}. ${what}` : what,
    photos: [],
    quantity: 1,
    during: null,
    event: null,
    match: null,
    fix: null,
  });
  await db.update(robotIssues).set({ fromIssueId: id }).where(eq(robotIssues.id, newId));
  return { id: newId, robotId: other.robotId };
}

