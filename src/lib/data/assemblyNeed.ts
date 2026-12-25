import "server-only";
import { and, eq, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { assemblySteps, assemblyTicks, systems } from "@/db/schema";
import { blockingParts, makeReadiness, type Blocking } from "@/lib/assembly/ready";
import { makeBook } from "@/lib/assembly/view";
import { loadAssembly } from "./assembly";

// The robot's parts that assembly steps wait for (lib/assembly/ready.ts), for the order of Shop
// Fab's batches. A robot with no step left to do costs one small query.
export async function assemblyNeed(robotId: string): Promise<Map<string, Blocking>> {
  const [open] = await db
    .select({ id: assemblySteps.id })
    .from(assemblySteps)
    .leftJoin(systems, eq(systems.id, assemblySteps.systemId))
    .leftJoin(assemblyTicks, eq(assemblyTicks.stepId, assemblySteps.id))
    .where(and(or(eq(assemblySteps.robotId, robotId), eq(systems.robotId, robotId)), isNull(assemblyTicks.stepId)))
    .limit(1);
  if (!open) return new Map();
  const data = await loadAssembly(robotId, { stock: true });
  return blockingParts(makeReadiness(makeBook(data), data));
}
