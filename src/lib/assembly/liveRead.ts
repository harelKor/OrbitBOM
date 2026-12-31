import "server-only";
import { and, asc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { assemblySteps, assemblySubParts, assemblySubs, assemblyTicks, members, parts, systems } from "@/db/schema";
import { inIds } from "@/db/ids";
import { layoutWord, type Live } from "./live";
import { whoIsOn } from "./workingSave";

// The rows a tick or "I'm on it" moves (live.ts), read for the press's answer and for the ticks route.

// The robot's approved steps (or one of them) with their ticks, as the page's data has them.
export async function stepTicks(robotId: string, stepId?: string) {
  const rows = await db
    .select({ id: assemblySteps.id, updatedAt: assemblySteps.updatedAt, at: assemblyTicks.doneAt, by: members.name })
    .from(assemblySteps)
    .leftJoin(systems, eq(systems.id, assemblySteps.systemId))
    .leftJoin(assemblyTicks, eq(assemblyTicks.stepId, assemblySteps.id))
    .leftJoin(members, eq(members.id, assemblyTicks.memberId))
    .where(and(or(eq(systems.robotId, robotId), eq(assemblySteps.robotId, robotId)), eq(assemblySteps.draft, false), stepId ? eq(assemblySteps.id, stepId) : undefined));
  return rows.map((r) => ({ id: r.id, updatedAt: r.updatedAt.toISOString(), tick: r.at ? { by: r.by, at: r.at.toISOString() } : null }));
}

// The order of the steps and the sub-assemblies' names and parts, as one word (live.ts), in the order the
// page's data has them (lib/data/assembly.ts).
export async function robotLayout(robotId: string): Promise<string> {
  const own = db.select({ id: systems.id }).from(systems).where(eq(systems.robotId, robotId));
  const [steps, subs, subItems] = await Promise.all([
    db
      .select({ id: assemblySteps.id, systemId: assemblySteps.systemId, subCode: assemblySteps.subCode, kind: assemblySteps.kind, subRef: assemblySteps.subRef, draft: assemblySteps.draft })
      .from(assemblySteps)
      .where(or(inArray(assemblySteps.systemId, own), eq(assemblySteps.robotId, robotId)))
      .orderBy(asc(assemblySteps.position), asc(assemblySteps.createdAt)),
    db
      .select({ systemId: assemblySubs.systemId, code: assemblySubs.code, name: assemblySubs.name })
      .from(assemblySubs)
      .where(inArray(assemblySubs.systemId, own))
      .orderBy(asc(assemblySubs.position), asc(assemblySubs.code)),
    db.select({ systemId: assemblySubParts.systemId, item: assemblySubParts.partKey, code: assemblySubParts.code }).from(assemblySubParts).where(inArray(assemblySubParts.systemId, own)),
  ]);
  return layoutWord({ steps, subs, subItems });
}

// In Robot counts: of the parts named (zeros too), or of every part of the robot with copies in (`allParts`).
async function inRobotOf(robotId: string, ids?: string[]): Promise<Record<string, number>> {
  if (ids && !ids.length) return {};
  const rows = await db
    .select({ id: parts.id, n: parts.inRobot })
    .from(parts)
    .innerJoin(systems, eq(systems.id, parts.systemId))
    .where(and(eq(systems.robotId, robotId), isNull(parts.removedFromCadAt), isNull(parts.spareOf), ids ? inIds(parts.id, ids) : gt(parts.inRobot, 0)));
  return Object.fromEntries(rows.map((r) => [r.id, r.n]));
}

const workingOf = async (robotId: string) => Object.fromEntries(await whoIsOn(robotId));

// After a tick: that step's tick, who is on what (Done lets go of the step), and the parts it counted.
export async function liveAfterTick(robotId: string, stepId: string, partIds: string[]): Promise<Live> {
  const [rows, working, inRobot] = await Promise.all([stepTicks(robotId, stepId), workingOf(robotId), inRobotOf(robotId, partIds)]);
  return { ticks: Object.fromEntries(rows.map((r) => [r.id, r.tick])), working, inRobot };
}

// After "I'm on it": who is on what.
export async function liveWorking(robotId: string): Promise<Live> {
  return { working: await workingOf(robotId) };
}

// Everything, for a page that saw the word move.
export async function liveAll(robotId: string, rows: Awaited<ReturnType<typeof stepTicks>>, working: Live["working"]): Promise<Live> {
  return { ticks: Object.fromEntries(rows.map((r) => [r.id, r.tick])), working, inRobot: await inRobotOf(robotId), allParts: true };
}
