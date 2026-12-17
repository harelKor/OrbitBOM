"use server";

import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { FOLDER_NAME_MAX, KEPT_FOLDERS } from "@/config/robotFolders";
import { requireCapability } from "@/lib/mode";

// Editing the Robots panel's folders (Harel, 2026-12-17): whoever can move a robot into a folder
// (manage) can add, rename, reorder and delete them.
type Result = { error?: string };
const { robotFolders, robots } = schema;

function cleanName(name: string): string | { error: string } {
  const label = name.trim().replace(/\s+/g, " ");
  if (!label) return { error: "Give the folder a name." };
  if (label.length > FOLDER_NAME_MAX) return { error: `At most ${FOLDER_NAME_MAX} letters.` };
  return label;
}

export async function addRobotFolder(name: string): Promise<Result> {
  await requireCapability("manage");
  const label = cleanName(name);
  if (typeof label !== "string") return label;
  await db.insert(robotFolders).values({
    key: `f-${randomUUID().slice(0, 8)}`,
    label,
    position: sql`(select coalesce(max(${robotFolders.position}), -1) + 1 from ${robotFolders})`,
  });
  revalidatePath("/", "layout");
  return {};
}

export async function renameRobotFolder(key: string, name: string): Promise<Result> {
  await requireCapability("manage");
  const label = cleanName(name);
  if (typeof label !== "string") return label;
  const done = await db.update(robotFolders).set({ label }).where(eq(robotFolders.key, key)).returning({ key: robotFolders.key });
  if (!done.length) return { error: "That folder is gone." };
  revalidatePath("/", "layout");
  return {};
}

// One step up or down: the whole order is written again, so old equal positions sort themselves out.
export async function moveRobotFolder(key: string, by: -1 | 1): Promise<Result> {
  await requireCapability("manage");
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('robot_folders'))`);
    const rows = await tx.select({ key: robotFolders.key }).from(robotFolders).orderBy(asc(robotFolders.position), asc(robotFolders.createdAt));
    const keys = rows.map((r) => r.key);
    const at = keys.indexOf(key);
    const to = at + by;
    if (at < 0 || to < 0 || to >= keys.length) return;
    [keys[at], keys[to]] = [keys[to], keys[at]];
    for (const [i, k] of keys.entries()) await tx.update(robotFolders).set({ position: i }).where(eq(robotFolders.key, k));
  });
  revalidatePath("/", "layout");
  return {};
}

// Its robots go back to the top of the panel. Old and Practice mean something and stay.
export async function deleteRobotFolder(key: string): Promise<Result> {
  await requireCapability("manage");
  if (KEPT_FOLDERS.includes(key)) return { error: "This folder is kept: rename it instead." };
  await db.transaction(async (tx) => {
    await tx.update(robots).set({ folder: null }).where(eq(robots.folder, key));
    await tx.delete(robotFolders).where(eq(robotFolders.key, key));
  });
  revalidatePath("/", "layout");
  return {};
}
