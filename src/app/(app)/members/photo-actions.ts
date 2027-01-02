"use server";

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { logAdmin } from "@/lib/adminLog";
import { requireAdmin } from "@/lib/auth";
import { afterResponse } from "@/lib/later";
import { isJpeg, MEMBER_PHOTO_MAX, photoUrl } from "@/lib/members/photo";
import { deleteObject, putObject } from "@/lib/storage/r2";
import { isUuid } from "@/lib/uuid";

const { members } = schema;

// An admin gives a member a picture (Harel, 2027-01-02): a small square JPEG the browser already cropped, as
// base64. It doesn't redraw the page, since Add pictures sends many, one after the other.
export async function setMemberPhoto(memberId: string, jpeg: string): Promise<{ error?: string }> {
  const admin = await requireAdmin();
  if (!isUuid(memberId) || typeof jpeg !== "string" || jpeg.length > MEMBER_PHOTO_MAX * 1.4) return { error: "That picture is too big." };
  const bytes = new Uint8Array(Buffer.from(jpeg, "base64"));
  if (!isJpeg(bytes) || bytes.length > MEMBER_PHOTO_MAX) return { error: "That file isn't a picture." };
  const [was] = await db.select({ name: members.name, photoKey: members.photoKey, avatarUrl: members.avatarUrl }).from(members).where(eq(members.id, memberId));
  if (!was) return { error: "That member isn't here any more." };
  const key = `members/photos/${randomUUID()}.jpg`;
  await putObject(key, bytes, "image/jpeg");
  await db
    .update(members)
    .set({ photoKey: key, avatarUrl: photoUrl(memberId, key), ...(!was.photoKey && { googlePicture: was.avatarUrl }) })
    .where(eq(members.id, memberId));
  if (was.photoKey) await afterResponse(() => deleteObject(was.photoKey!));
  await logAdmin(admin.id, "Gave a picture", was.name);
  return {};
}

// Back to their Google picture (or initials).
export async function removeMemberPhoto(memberId: string): Promise<{ error?: string }> {
  const admin = await requireAdmin();
  if (!isUuid(memberId)) return {};
  const [was] = await db.select({ name: members.name, photoKey: members.photoKey, google: members.googlePicture }).from(members).where(eq(members.id, memberId));
  if (!was?.photoKey) return {};
  await db.update(members).set({ photoKey: null, googlePicture: null, avatarUrl: was.google }).where(eq(members.id, memberId));
  await afterResponse(() => deleteObject(was.photoKey!));
  await logAdmin(admin.id, "Took a picture away", was.name);
  revalidatePath("/members");
  return {};
}
