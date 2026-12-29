import "server-only";
import { and, eq, gt, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { assemblySteps, assemblyTicks, assemblyWorking, members, systems } from "@/db/schema";
import { firstName, workingSince, type Worker } from "./working";

type Exec = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
const ofRobot = (robotId: string) => or(eq(assemblySteps.robotId, robotId), eq(systems.robotId, robotId));

// Who is on this robot's steps now. The ones that ended by themselves are left out here, on every read.
export async function whoIsOn(robotId: string, exec: Exec = db): Promise<Map<string, Worker>> {
  const rows = await exec
    .select({ stepId: assemblyWorking.stepId, id: assemblyWorking.memberId, name: members.name, since: assemblyWorking.since })
    .from(assemblyWorking)
    .innerJoin(assemblySteps, eq(assemblySteps.id, assemblyWorking.stepId))
    .innerJoin(members, eq(members.id, assemblyWorking.memberId))
    .leftJoin(systems, eq(systems.id, assemblySteps.systemId))
    .where(and(ofRobot(robotId), gt(assemblyWorking.since, workingSince(Date.now()))));
  return new Map(rows.map((r) => [r.stepId, { id: r.id, by: firstName(r.name), since: r.since.toISOString() }]));
}

export type WorkResult = { ok: true } | { gone: true } | { done: true } | { by: Worker };

// "I'm on it" pressed (`on`), or pressed again. `over`: whose place the member said they take; anyone else
// there by now is named, and nothing changes.
export async function setWorking(robotId: string, memberId: string, stepId: string, on: boolean, over: string | null = null): Promise<WorkResult> {
  return db.transaction(async (tx) => {
    // One press at a time on a robot: two members swapping steps would wait for each other.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`assembly-working:${robotId}`}))`);
    const [step] = await tx
      .select({ draft: assemblySteps.draft, ticked: assemblyTicks.stepId, systemId: assemblySteps.systemId, subCode: assemblySteps.subCode, subRef: assemblySteps.subRef, kind: assemblySteps.kind })
      .from(assemblySteps)
      .leftJoin(systems, eq(systems.id, assemblySteps.systemId))
      .leftJoin(assemblyTicks, eq(assemblyTicks.stepId, assemblySteps.id))
      .where(and(eq(assemblySteps.id, stepId), ofRobot(robotId)));
    if (!step || step.draft) return { gone: true };
    if (!on) {
      await tx.delete(assemblyWorking).where(and(eq(assemblyWorking.stepId, stepId), eq(assemblyWorking.memberId, memberId)));
      return { ok: true };
    }
    if (step.ticked) return { done: true };
    const there = (await whoIsOn(robotId, tx)).get(stepId);
    if (there && there.id !== memberId && there.id !== over) return { by: there };
    await tx.delete(assemblyWorking).where(or(eq(assemblyWorking.memberId, memberId), eq(assemblyWorking.stepId, stepId)));
    // Taken over from who has the whole sub-assembly this step is in, or from who is on a step inside this one:
    // they let go of theirs too. Wherever else they went by now stays theirs.
    const near = !step.systemId ? null : step.subCode ? and(eq(assemblySteps.kind, "sub"), eq(assemblySteps.subRef, step.subCode)) : step.kind === "sub" && step.subRef ? eq(assemblySteps.subCode, step.subRef) : null;
    if (over && near) {
      const theirs = tx.select({ id: assemblySteps.id }).from(assemblySteps).where(and(eq(assemblySteps.systemId, step.systemId!), near));
      await tx.delete(assemblyWorking).where(and(eq(assemblyWorking.memberId, over), inArray(assemblyWorking.stepId, theirs)));
    }
    await tx.insert(assemblyWorking).values({ stepId, memberId });
    return { ok: true };
  });
}
