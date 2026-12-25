"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { checkCapability } from "@/lib/mode";
import { PitError, addLines, addTeamTools, closeEvent, deleteEvent, deleteLine, editEvent, saveLine, setPhoto, setTick, startEvent, type LineRef } from "@/lib/pit/events";
import { parsePaste } from "@/lib/pit/paste";
import type { PitTick } from "@/lib/pit/stages";
import { PHOTO_MAX_BYTES, checkUpload, deleteObject } from "@/lib/storage/r2";

// The Pit page's actions (plan/pit-page.md). Admins start, change, close and delete an event; any
// team member adds, changes, deletes and ticks lines (Harel, 2026-12-24).

type Result = { error?: string; id?: string };

const PHOTO_KEY = /^inventory\/photos\/[0-9a-f-]{36}\.jpg$/; // uploaded as inventory photos are

const optional = (max: number) => z.string().trim().max(max).nullable().transform((v) => v || null);
const eventSchema = z.object({
  name: z.string().trim().min(1, "Name the event.").max(120),
  startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.").nullable(),
  robotId: z.uuid().nullable(),
});
const refSchema = z.union([z.object({ id: z.uuid() }), z.object({ partId: z.uuid() })]);
const listSchema = z.enum(["spares", "tools"]);
const lineSchema = z.object({ name: z.string().trim().min(1, "Name the line.").max(200), section: optional(80), amount: optional(60), box: optional(80), itemId: z.uuid().nullable() });
const stageSchema = z.enum(["packed", "checked", "back"]);

// Runs a save, answering with why it was refused; anything else that goes wrong is thrown as usual.
async function saved<T extends object>(run: () => Promise<T | void>): Promise<T & { error?: string }> {
  try {
    const out = await run();
    revalidatePath("/pit");
    return (out ?? {}) as T & { error?: string };
  } catch (e) {
    if (e instanceof PitError) return { error: e.message } as T & { error?: string };
    if (e instanceof z.ZodError) return { error: e.issues[0]?.message ?? "Check what you typed." } as T & { error?: string };
    throw e;
  }
}

export async function startPitEvent(fields: unknown, copyFrom: string | null): Promise<Result> {
  const { member, error } = await checkCapability("manage");
  if (!member) return { error };
  return saved(async () => ({ id: await startEvent(eventSchema.parse(fields), z.union([z.uuid(), z.literal("team")]).nullable().parse(copyFrom), member.id) }));
}

export async function editPitEvent(eventId: string, fields: unknown): Promise<Result> {
  const { member, error } = await checkCapability("manage");
  if (!member) return { error };
  return saved(async () => editEvent(z.uuid().parse(eventId), eventSchema.parse(fields)));
}

export async function closePitEvent(eventId: string, closed: boolean): Promise<Result> {
  const { member, error } = await checkCapability("manage");
  if (!member) return { error };
  return saved(async () => closeEvent(z.uuid().parse(eventId), closed === true));
}

export async function deletePitEvent(eventId: string): Promise<Result> {
  const { member, error } = await checkCapability("manage");
  if (!member) return { error };
  return saved(async () => deleteEvent(z.uuid().parse(eventId), member.id));
}

export async function savePitLine(eventId: string, ref: LineRef | null, list: string, fields: unknown): Promise<Result> {
  const { member, error } = await checkCapability("work");
  if (!member) return { error };
  return saved(async () => saveLine(z.uuid().parse(eventId), refSchema.nullable().parse(ref), listSchema.parse(list), lineSchema.parse(fields), member.id));
}

export async function pastePitLines(eventId: string, list: string, section: string | null, text: string): Promise<Result> {
  const { member, error } = await checkCapability("work");
  if (!member) return { error };
  return saved(async () => {
    const lines = parsePaste(z.string().max(100_000, "That's too much to paste at once.").parse(text));
    if (!lines.length) throw new PitError("Paste at least one row.");
    await addLines(z.uuid().parse(eventId), listSchema.parse(list), optional(80).parse(section), lines, member.id);
  });
}

export async function addPitTeamTools(eventId: string): Promise<Result> {
  const { member, error } = await checkCapability("work");
  if (!member) return { error };
  return saved(async () => addTeamTools(z.uuid().parse(eventId), member.id));
}

export async function deletePitLine(eventId: string, lineId: string): Promise<Result> {
  const { member, error } = await checkCapability("work");
  if (!member) return { error };
  return saved(async () => deleteLine(z.uuid().parse(eventId), z.uuid().parse(lineId), member.id));
}

export async function tickPitLine(eventId: string, ref: LineRef, what: string, on: boolean): Promise<{ error?: string; tick?: PitTick | null }> {
  const { member, error } = await checkCapability("work");
  if (!member) return { error };
  return saved(async () => ({ tick: await setTick(z.uuid().parse(eventId), refSchema.parse(ref), stageSchema.parse(what), on === true, member.id) }));
}

export async function setPitPhoto(eventId: string, ref: LineRef, key: string | null): Promise<Result> {
  const { member, error } = await checkCapability("work");
  if (!member) return { error };
  if (key !== null) {
    if (typeof key !== "string" || !PHOTO_KEY.test(key)) return { error: "Unknown photo." };
    const bad = await checkUpload(key, PHOTO_MAX_BYTES);
    if (bad) return { error: bad };
  }
  return saved(async () => {
    const old = await setPhoto(z.uuid().parse(eventId), refSchema.parse(ref), key, member.id);
    if (old) await deleteObject(old).catch(() => {});
  });
}
