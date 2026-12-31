"use server";

import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { isPrototypes } from "@/config/robotKinds";
import { db, schema } from "@/db";
import { logAdmin } from "@/lib/adminLog";
import { requireCapability } from "@/lib/mode";
import { bringBack, putBackOnShelf, retirePrototype } from "@/lib/prototypes/retire";
import { cleanTest } from "@/lib/prototypes/tests";
import { checkUpload, PHOTO_MAX_BYTES, presignUpload, StorageNotConfiguredError } from "@/lib/storage/r2";
import { takeUpload, UPLOAD_CAP_REACHED } from "@/lib/storage/uploadCap";
import { startSize, TEST_PHOTO } from "@/lib/storage/uploads";
import { isUuid } from "@/lib/uuid";

// A prototype's test cards (Harel, 2026-12-31): any team member fills them in, beside the prototype.
// Retire and Bring back are the CAD Team's and admins', who made it; anyone puts its parts back on the shelf.

const { systems, robots, prototypeTests } = schema;

export async function startTestPhoto(size?: number): Promise<{ url: string; key: string } | { error: string }> {
  const member = await requireCapability("work");
  const sized = startSize(size, PHOTO_MAX_BYTES);
  if ("error" in sized) return sized;
  if (!(await takeUpload(member.id, sized.bytes))) return { error: UPLOAD_CAP_REACHED };
  try {
    const key = `prototypes/photos/${randomUUID()}.jpg`;
    return { url: await presignUpload(key, sized.bytes), key };
  } catch (err) {
    if (err instanceof StorageNotConfiguredError) return { error: err.message };
    throw err;
  }
}

// A new card brings its own id, so a save repeated after a lost answer makes no second one.
export async function saveTest(systemId: string, testId: string, isNew: boolean, input: unknown): Promise<{ error?: string }> {
  const member = await requireCapability("work");
  if (!isUuid(systemId) || !isUuid(testId)) return { error: "Unknown prototype." };
  const r = cleanTest(input, (key) => TEST_PHOTO.test(key));
  if ("error" in r) return r;
  if (r.set.photoKey) {
    const bad = await checkUpload(r.set.photoKey, PHOTO_MAX_BYTES);
    if (bad) return { error: bad };
  }
  const [s] = await db.select({ kind: robots.kind }).from(systems).innerJoin(robots, eq(robots.id, systems.robotId)).where(eq(systems.id, systemId));
  if (!s || !isPrototypes(s.kind)) return { error: "Unknown prototype." };
  if (isNew) {
    const { question, ...rest } = r.set;
    if (!question) return { error: "Write what you want to find out." };
    await db.insert(prototypeTests).values({ id: testId, systemId, question, ...rest, memberId: member.id }).onConflictDoNothing();
  } else if (Object.keys(r.set).length) {
    const done = await db.update(prototypeTests).set(r.set).where(and(eq(prototypeTests.id, testId), eq(prototypeTests.systemId, systemId))).returning({ id: prototypeTests.id });
    if (!done.length) return { error: "That test is gone." };
  }
  revalidatePath("/robots", "layout");
  return {};
}

const idList = (ids: unknown): string[] => (Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string" && isUuid(id)).slice(0, 2000) : []);
const refresh = () => {
  revalidatePath("/", "layout"); // the side panel, the queues, the shelf's counts
};

export async function retirePrototypeAction(systemId: string, back: string[]): Promise<{ error?: string }> {
  const member = await requireCapability("shape");
  if (!isUuid(systemId)) return { error: "Unknown prototype." };
  const { name } = await retirePrototype(systemId, idList(back), member);
  await logAdmin(member.id, "Retired a prototype", name);
  refresh();
  return {};
}

export async function putBackAction(systemId: string, ids: string[]): Promise<{ error?: string }> {
  const member = await requireCapability("work");
  if (!isUuid(systemId)) return { error: "Unknown prototype." };
  await putBackOnShelf(systemId, idList(ids), member);
  refresh();
  return {};
}

export async function bringBackAction(systemId: string): Promise<{ error?: string; gone?: string[]; kept?: number }> {
  const member = await requireCapability("shape");
  if (!isUuid(systemId)) return { error: "Unknown prototype." };
  const { name, gone, kept } = await bringBack(systemId, member);
  await logAdmin(member.id, "Brought a prototype back", name);
  refresh();
  return { gone, kept };
}
