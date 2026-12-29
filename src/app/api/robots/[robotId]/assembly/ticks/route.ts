import { and, eq, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { ticksWord } from "@/lib/assembly/doing";
import { whoIsOn } from "@/lib/assembly/workingSave";
import { myAccess } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

const { assemblySteps, assemblyTicks, systems } = schema;

// One short word that changes when a step was ticked, taken back or edited, or someone started
// or stopped building one: an open Assembly page asks for it (components/assembly/useOthersTicks.ts) and
// reads the page again only when it moved.
export async function GET(_request: Request, { params }: { params: Promise<{ robotId: string }> }) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { robotId } = await params;
  const mine = await myAccess(); // null: every project is open
  if (!isUuid(robotId) || (mine && !mine.open.has(robotId))) return NextResponse.json({ error: "Unknown robot." }, { status: 404 });
  const [on, rows] = await Promise.all([
    whoIsOn(robotId),
    db
      .select({ at: assemblyTicks.doneAt, updatedAt: assemblySteps.updatedAt })
      .from(assemblySteps)
      .leftJoin(systems, eq(systems.id, assemblySteps.systemId))
      .leftJoin(assemblyTicks, eq(assemblyTicks.stepId, assemblySteps.id))
      .where(and(or(eq(systems.robotId, robotId), eq(assemblySteps.robotId, robotId)), eq(assemblySteps.draft, false))),
  ]);
  return NextResponse.json({ word: ticksWord(rows.map((r) => ({ at: r.at?.toISOString() ?? null, updatedAt: r.updatedAt.toISOString() })), [...on].map(([step, w]) => ({ step, member: w.id }))) });
}
