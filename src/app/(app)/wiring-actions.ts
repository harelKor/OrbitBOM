"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { logAdmin } from "@/lib/adminLog";
import { setPartWeight } from "@/lib/check/store";
import { checkCapability } from "@/lib/mode";
import { robotClosed } from "@/lib/projectAccess";
import { RefusedError } from "@/lib/refused";
import { isUuid } from "@/lib/uuid";
import { hideWiring, setTicks, showWiring } from "@/lib/wiring/store";
import { weightKey } from "@/lib/wiring/weight";

// The Wiring page's saves (plan/robot-wiring.md). The wiring itself is never edited here: a session with
// Claude sends a new one (MCP publish_wiring).

export type WiringResult = { error?: string };

async function refused(run: () => Promise<unknown>): Promise<WiringResult> {
  try {
    await run();
    return {};
  } catch (err) {
    if (err instanceof RefusedError) return { error: err.message };
    throw err;
  }
}

// Doesn't draw the page again: it keeps its own ticks (WiringPage.tsx).
export async function tickWiring(robotId: string, keys: string[], on: boolean): Promise<WiringResult> {
  const { member, error } = await checkCapability("work");
  if (!member) return { error };
  if (!isUuid(robotId) || (await robotClosed(robotId))) return { error: "Unknown robot." };
  if (!Array.isArray(keys) || !keys.length || keys.length > 600 || keys.some((k) => typeof k !== "string" || k.length > 250) || typeof on !== "boolean") return { error: "Unknown step." };
  return refused(() => setTicks(robotId, keys, on, member.id));
}

// One piece or one metre off the scale, for every robot; null goes back to what was sent.
export async function weighWiringPart(name: string, grams: number | null): Promise<WiringResult> {
  const { member, error } = await checkCapability("check");
  if (!member) return { error };
  if (typeof name !== "string" || !name || name.length > 80) return { error: "Unknown part." };
  if (grams !== null && !(typeof grams === "number" && Number.isFinite(grams) && grams > 0 && grams < 100_000)) return { error: "Type the weight in grams." };
  await setPartWeight(weightKey(name), grams === null ? null : Math.round(grams * 100) / 100, member.id);
  return {};
}

export async function shareWiring(robotId: string, wiringId: string | null): Promise<WiringResult> {
  const { member, error } = await checkCapability("manage");
  if (!member) return { error };
  if (!isUuid(robotId) || (wiringId !== null && !isUuid(wiringId))) return { error: "Unknown robot." };
  const [robot] = await db.select({ name: schema.robots.name }).from(schema.robots).where(eq(schema.robots.id, robotId));
  if (!robot) return { error: "Unknown robot." };
  const done = await refused(async () => {
    const seq = wiringId ? await showWiring(robotId, wiringId) : (await hideWiring(robotId), null);
    await logAdmin(member.id, seq ? "Showed a wiring to the team" : "Hid a wiring", robot.name, seq ? `W${seq}` : null);
  });
  if (!done.error) revalidatePath(`/robots/${robotId}`, "layout");
  return done;
}
