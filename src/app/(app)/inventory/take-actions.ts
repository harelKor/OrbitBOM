"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ROBOT_COOKIE } from "@/components/shell/mode";
import { pickRobot } from "@/components/shell/pickRobot";
import { isPrototypes, isProject } from "@/config/robotKinds";
import { requireMember } from "@/lib/auth";
import { listCategories } from "@/lib/data/categories";
import { lendOpen, listLends } from "@/lib/data/lends";
import { undoBatch } from "@/lib/actions/revert";
import { NotEnough, NothingToLend, undoTaken } from "@/lib/inventory/lends";
import { TakeAsk, TakeError, takeItem, type TakeTo, type TakeUndo } from "@/lib/inventory/take";
import { checkCapability } from "@/lib/mode";
import { listMyRobots, systemClosed } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

// Take (Harel, 2026-12-27; src/lib/inventory/take.ts).

export type TakeOptions = {
  robot: { id: string; name: string; prototypes: boolean; project: boolean; systems: { id: string; name: string }[] } | null;
  lends: { id: string; name: string; use: boolean }[];
};

// Where a part can go: the systems of the robot picked in the Projects panel (its cookie), and the
// teams and other uses that have parts out. A GET read (lib/readList.ts).
export async function takeOptions(): Promise<TakeOptions> {
  await requireMember();
  const [robots, all, jar] = await Promise.all([listMyRobots(), listLends(), cookies()]);
  const robot = pickRobot(robots, jar.get(ROBOT_COOKIE)?.value);
  const seen = new Set<string>();
  // Newest first; a team with two open lends is one line.
  const lends = all.filter((l) => l.direction === "out" && lendOpen(l)).flatMap((l) => {
    const key = `${l.kind}:${l.team.toLowerCase()}`;
    return seen.has(key) ? [] : (seen.add(key), [{ id: l.id, name: l.team, use: l.kind !== "team" }]);
  });
  return {
    robot: robot && { id: robot.id, name: robot.name, prototypes: isPrototypes(robot.kind), project: isProject(robot.kind), systems: robot.systems.filter((s) => !s.retired).map((s) => ({ id: s.id, name: s.name })) },
    lends,
  };
}

const named = (message: string) => z.string().trim().min(1, message).max(120);
const input = z.object({
  itemId: z.uuid(),
  count: z.number().int("Type a whole number.").min(1, "Type how many you took.").max(100000),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("system"), id: z.uuid() }),
    z.object({ kind: z.literal("prototype"), robotId: z.uuid(), name: named("Name the prototype.") }),
    z.object({ kind: z.literal("lend"), id: z.uuid() }),
    z.object({ kind: z.literal("team"), name: named("Write the team's number or name.") }),
    z.object({ kind: z.literal("use"), name: named("Write what it's for.") }),
    z.object({ kind: z.literal("project"), name: named("Name the project.") }),
  ]),
  // The answer to `ask`: those are the units its BOM has already, or more on top.
  own: z.enum(["same", "extra"]).optional(),
});

export type TakeAnswer = { error?: string; message?: string; undo?: TakeUndo; ask?: TakeAsk["ask"] };
export async function takeFromShelf(raw: { itemId: string; count: number; day: string; to: TakeTo; own?: "same" | "extra" }): Promise<TakeAnswer> {
  const { member, error } = await checkCapability("work");
  if (error !== undefined) return { error };
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Unknown item." };
  const { itemId, count, day, to, own } = parsed.data;
  // A Build Team member takes for the projects open to them (lib/projectAccess.ts).
  const closed = to.kind === "system" ? await systemClosed(to.id) : to.kind === "prototype" && (await listMyRobots()).some((r) => r.id === to.robotId && r.locked);
  if (closed) return { error: "That project isn't open to you yet." };
  const cats = await listCategories();
  try {
    const { name, place, waits, already, undo } = await takeItem(itemId, count, to, { memberId: member.id, via: "ui", cats, day }, own);
    if (to.kind === "prototype") revalidatePath("/", "layout");
    else {
      revalidatePath("/inventory", "layout");
      if (to.kind === "system") {
        revalidatePath("/robots", "layout");
        revalidatePath("/cots", "layout");
      }
    }
    const took = `Took ${count} × ${name} for ${place}.`;
    return {
      // The line that needs more remembers them, and turns In Stock with the last ones (Harel, 2026-12-29).
      message: waits ? `Took ${count} × ${name} for ${place}: ${waits.taken} of ${waits.of} taken.` : already && !undo ? `${place}'s BOM had them already. Nothing to change.` : took,
      ...(undo && { undo }),
    };
  } catch (e) {
    if (e instanceof TakeAsk) return { ask: e.ask };
    if (e instanceof TakeError || e instanceof NotEnough) return { error: e.message };
    if (e instanceof NothingToLend) return { error: "The count says none are left. Fix the count first." };
    throw e;
  }
}

// The toast's Undo: this Take only, whatever was done since. `undone` and `batchId` are for the top bar's
// Undo, which must not undo the undoing.
export async function undoTake(raw: TakeUndo): Promise<{ error?: string; message?: string; undone?: string; batchId?: string }> {
  const { member, error } = await checkCapability("work");
  if (error !== undefined) return { error };
  if (!isUuid(raw?.batchId) || (raw.lendId !== undefined && !isUuid(raw.lendId))) return { error: "Nothing left to undo." };
  if (raw.lendId) {
    const cats = await listCategories();
    if (!(await undoTaken(raw.lendId, raw.batchId, { memberId: member.id, via: "ui", cats }))) return { error: "Some of it came back or was removed since. Change it in Lent items." };
    revalidatePath("/inventory", "layout");
    return { message: "Back on the shelf." };
  }
  const r = await undoBatch(raw.batchId, member.id);
  revalidatePath("/inventory", "layout");
  revalidatePath("/robots", "layout");
  revalidatePath("/cots", "layout");
  return r.batchId ? { message: r.message, undone: raw.batchId, batchId: r.batchId } : { error: r.message };
}
