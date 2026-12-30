"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { PART_FILE_TYPES, type PartFileType } from "@/config/fileTypes";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { RELEASED_LATER } from "@/config/statuses";
import { requireCapability } from "@/lib/mode";
import { READY_STATUSES } from "@/lib/fab";
import { forgetGcodeParts, keepGcodeParts } from "@/lib/fab/staleDb";
import { applyPartChanges } from "@/lib/parts/apply";
import { replacePartFile } from "@/lib/parts/files";
import { computeStatus, statusMachine } from "@/lib/status";
import { StorageNotConfiguredError, deleteObject, fileKey, isFileKey, objectSize, presignUpload, startedBytes, UPLOAD_SIZE_CHANGED } from "@/lib/storage/r2";
import { takeUpload, UPLOAD_CAP_REACHED } from "@/lib/storage/uploadCap";
import { RELOAD_TO_UPLOAD, uploadSizeProblem } from "@/lib/storage/uploads";
import { isUuid } from "@/lib/uuid";

const { partFiles, groupFiles, groupMembers, parts, partGroups } = schema;
const MAX_BYTES = 200 * 1024 * 1024;

// Files hang off a part or a part group, one file per type each, as in FRCBOM.
export type FileOwner = { kind: "part" | "group"; id: string };

const isType = (t: string): t is PartFileType => PART_FILE_TYPES.some((f) => f.id === t);
const prefix = (owner: FileOwner, type: string) => `${owner.kind}s/${owner.id}/${type}`;
const validOwner = (o: FileOwner) => (o.kind === "part" || o.kind === "group") && isUuid(o.id);

function refresh() {
  revalidatePath("/robots", "layout");
}

export type UploadStart = { error: string } | { url: string; key: string };

// Step 1 of an upload: a presigned PUT the browser sends the file to, signed for its exact size.
export async function startUpload(owner: FileOwner, type: string, filename: string, size: number): Promise<UploadStart> {
  if (!validOwner(owner) || !isType(type)) return { error: "Unknown file type." };
  // A part's files (its drawing) are the CAD Team's; a fab batch's G-code is any team's.
  const member = await requireCapability(owner.kind === "part" ? "draw" : "work");
  if (typeof filename !== "string" || !filename.trim()) return { error: "The file has no name." };
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 0) return { error: RELOAD_TO_UPLOAD };
  if (size > MAX_BYTES) return { error: "Files can be at most 200 MB." };
  const table = owner.kind === "part" ? parts : partGroups;
  const [row] = await db.select({ id: table.id }).from(table).where(eq(table.id, owner.id));
  if (!row) return { error: `Unknown ${owner.kind}.` };
  if (!(await takeUpload(member.id, size))) return { error: UPLOAD_CAP_REACHED };
  try {
    const key = fileKey(prefix(owner, type), filename);
    return { url: await presignUpload(key, size), key };
  } catch (err) {
    if (err instanceof StorageNotConfiguredError) return { error: err.message };
    throw err;
  }
}

// Step 2: record the uploaded file, replacing the owner's previous file of that type.
export async function finishUpload(
  owner: FileOwner,
  type: string,
  key: string,
  filename: string,
  contentType: string,
): Promise<{ error?: string }> {
  if (!validOwner(owner)) return { error: "Unknown upload." };
  const member = await requireCapability(owner.kind === "part" ? "draw" : "work");
  if (!isType(type) || !isFileKey(prefix(owner, type), key)) {
    return { error: "Unknown upload." };
  }
  const size = await objectSize(key);
  if (size === null) return { error: "The upload didn't reach file storage. Try again." };
  // Kept only at most the size it was started (and counted) at.
  const bad = uploadSizeProblem(size, MAX_BYTES, startedBytes(key));
  if (bad) {
    await deleteObject(key).catch(() => {});
    return { error: bad === "kind" ? "Files can be at most 200 MB." : UPLOAD_SIZE_CHANGED };
  }
  const name = filename.slice(0, 255);
  if (owner.kind === "part") {
    await replacePartFile(owner.id, type, { key, filename: name, contentType: contentType || null, memberId: member.id });
  } else {
    const old = await db.transaction(async (tx) => {
      // Locks the batch, so two uploads of the same file at once replace each other in turn.
      await tx.select({ id: partGroups.id }).from(partGroups).where(eq(partGroups.id, owner.id)).for("update");
      const previous = await tx
        .delete(groupFiles)
        .where(and(eq(groupFiles.groupId, owner.id), eq(groupFiles.type, type)))
        .returning({ r2Key: groupFiles.r2Key });
      await tx.insert(groupFiles).values({ groupId: owner.id, type, r2Key: key, filename: name });
      // The parts the G-code was made for: one that joins or leaves later makes it out of date.
      if (type === "gcode") await keepGcodeParts(tx, owner.id, key);
      return previous;
    });
    // The same finish sent twice must not delete the file it just saved.
    await Promise.all(old.filter((f) => f.r2Key !== key).map((f) => deleteObject(f.r2Key)));
  }
  if (owner.kind === "group" && type === "gcode") await markGcoded(owner.id, member.id);
  refresh();
  return {};
}

// A fab batch's G-code is in: its parts waiting at the batch's machine move to Gcoded ("Sliced" on
// a printer), at a later process too; parts further along keep their status, and so does one that
// was never released (nothing says which shape it's made at).
const TO_START: string[] = [...READY_STATUSES, RELEASED_LATER];
async function markGcoded(groupId: string, memberId: string) {
  const rows = await db
    .select({ part: parts, machine: partGroups.machine })
    .from(groupMembers)
    .innerJoin(partGroups, eq(partGroups.id, groupMembers.groupId))
    .innerJoin(parts, eq(parts.id, groupMembers.partId))
    .where(and(eq(groupMembers.groupId, groupId), isNull(parts.removedFromCadAt)));
  const waits = (part: typeof parts.$inferSelect) => TO_START.includes(computeStatus(part)) && (!rows[0].machine || statusMachine(part) === rows[0].machine);
  const ids = rows.filter(({ part }) => waits(part)).map(({ part }) => part.id);
  // Checked again on the locked row: a piece counted meanwhile keeps its count.
  if (ids.length) {
    await applyPartChanges(ids, { status: "Gcoded" }, { memberId, via: "ui", onlyIf: waits });
  }
}

// Remove a fab batch's G-code (any member: it's the shop's working file, not a part's record).
export async function removeBatchGcode(groupId: string): Promise<{ error?: string }> {
  await requireCapability("work");
  if (!isUuid(groupId)) return { error: "Unknown fab." };
  const removed = await db
    .delete(groupFiles)
    .where(and(eq(groupFiles.groupId, groupId), eq(groupFiles.type, "gcode")))
    .returning({ r2Key: groupFiles.r2Key });
  await Promise.all(removed.map((f) => deleteObject(f.r2Key)));
  await forgetGcodeParts(groupId);
  refresh();
  return {};
}

// Remove a part's drawing file (the drawing window's Delete): the CAD Team's, like uploading it.
export async function removePartDrawingFile(partId: string): Promise<{ error?: string }> {
  await requireCapability("draw");
  if (!isUuid(partId)) return { error: "Unknown part." };
  const removed = await db
    .delete(partFiles)
    .where(and(eq(partFiles.partId, partId), eq(partFiles.type, "drawing")))
    .returning({ r2Key: partFiles.r2Key });
  await Promise.all(removed.map((f) => deleteObject(f.r2Key)));
  refresh();
  return {};
}

// Deleting files is an admin action (plan, Roles).
export async function deleteFile(kind: FileOwner["kind"], fileId: string): Promise<{ error?: string }> {
  await requireAdmin();
  if (!isUuid(fileId)) return { error: "Unknown file." };
  const table = kind === "part" ? partFiles : groupFiles;
  const [file] = await db.delete(table).where(eq(table.id, fileId)).returning({ r2Key: table.r2Key });
  if (file) await deleteObject(file.r2Key);
  refresh();
  return {};
}
