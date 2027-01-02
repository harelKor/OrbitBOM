"use server";

import { randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { SHOP_MACHINES } from "@/config/machines";
import { isTeam, type Team } from "@/config/teams";
import { requireAdmin } from "@/lib/auth";
import { approveJoinRequest, approveJoinRequests, INVITE_TTL_DAYS } from "@/lib/membership";
import { afterResponse } from "@/lib/later";
import { deleteObject } from "@/lib/storage/r2";
import { signOutPanels } from "@/lib/panelLogin";
import { endAccess, grantAccess } from "@/lib/projectAccess";
import { RefusedError } from "@/lib/refused";
import { saveTeam } from "@/lib/teams";
import { isUuid } from "@/lib/uuid";
import { logAdmin, nameOf } from "@/lib/adminLog";

export async function createInvite() {
  const admin = await requireAdmin();
  await logAdmin(admin.id, "Made an invite link");
  await db.insert(schema.invites).values({
    token: randomBytes(18).toString("base64url"),
    createdBy: admin.id,
    expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000),
  });
  revalidatePath("/members");
}

export async function revokeInvite(token: string) {
  await requireAdmin();
  await db
    .delete(schema.invites)
    .where(and(eq(schema.invites.token, token), isNull(schema.invites.usedAt)));
  revalidatePath("/members");
}

export async function approveRequest(userId: string, team: Team) {
  const admin = await requireAdmin();
  if (!isUuid(userId)) return;
  if (!isTeam(team)) throw new Error("Unknown team.");
  await approveJoinRequest(userId, team);
  const [r] = await db.select({ name: schema.joinRequests.name }).from(schema.joinRequests).where(eq(schema.joinRequests.userId, userId));
  await logAdmin(admin.id, "Approved to join", r?.name, team);
  revalidatePath("/members");
}

// "All as Build": the people the page showed, never someone who asked since.
export async function approveRequests(userIds: string[], team: Team): Promise<{ error?: string; approved?: number }> {
  const admin = await requireAdmin();
  if (!isTeam(team)) return { error: "Unknown team." };
  if (!Array.isArray(userIds) || userIds.length > 200) return { error: "Too many at once." };
  const approved = await approveJoinRequests([...new Set(userIds)].filter(isUuid), team);
  await logAdmin(admin.id, "Approved to join", `${approved} people`, team);
  revalidatePath("/members");
  return { approved };
}

// Ends one of a member's connector links for Claude.
export async function revokeClaudeLink(tokenId: string) {
  const admin = await requireAdmin();
  if (!isUuid(tokenId)) return;
  await logAdmin(admin.id, "Ended a Claude link");
  await db.delete(schema.mcpTokens).where(eq(schema.mcpTokens.id, tokenId));
  revalidatePath("/members");
}

export async function denyRequest(userId: string) {
  const admin = await requireAdmin();
  if (isUuid(userId)) {
    const [r] = await db.select({ name: schema.joinRequests.name }).from(schema.joinRequests).where(eq(schema.joinRequests.userId, userId));
    await logAdmin(admin.id, "Refused to join", r?.name);
  }
  await db
    .update(schema.joinRequests)
    .set({ status: "denied" })
    .where(eq(schema.joinRequests.userId, userId));
  revalidatePath("/members");
}

export async function setAdmin(memberId: string, isAdmin: boolean) {
  const admin = await requireAdmin();
  if (memberId === admin.id && !isAdmin) throw new RefusedError("You can't remove your own admin flag.");
  await db.update(schema.members).set({ isAdmin }).where(eq(schema.members.id, memberId));
  await logAdmin(admin.id, isAdmin ? "Made admin" : "Took admin away", await nameOf(memberId));
  revalidatePath("/members");
}

// Mentors approve or reject ticked-off CAD Review comments (Harel, 2026-11-08).
export async function setMentor(memberId: string, isMentor: boolean) {
  const admin = await requireAdmin();
  await db.update(schema.members).set({ isMentor }).where(eq(schema.members.id, memberId));
  await logAdmin(admin.id, isMentor ? "Made mentor" : "Took mentor away", await nameOf(memberId));
  revalidatePath("/members");
}

// The machines a Build Team member works: Shop Fab's Work mode opens on them (Harel, 2026-12-25).
export async function setMemberMachines(memberId: string, machines: string[]) {
  const admin = await requireAdmin();
  if (!isUuid(memberId)) throw new Error("Unknown member.");
  const picked = SHOP_MACHINES.map((m) => m.id as string).filter((id) => machines.includes(id));
  await db.update(schema.members).set({ machines: picked }).where(eq(schema.members.id, memberId));
  await logAdmin(admin.id, "Set machines", await nameOf(memberId), SHOP_MACHINES.filter((m) => picked.includes(m.id)).map((m) => m.name).join(", ") || "none");
  revalidatePath("/members");
}

// Deleting the row also ends their Onshape panel sessions: a panel cookie needs its member row,
// and a member who rejoins gets a new id.
export async function removeMember(memberId: string) {
  const admin = await requireAdmin();
  if (memberId === admin.id) throw new RefusedError("You can't remove yourself.");
  const name = await nameOf(memberId);
  const [gone] = await db.delete(schema.members).where(eq(schema.members.id, memberId)).returning({ photoKey: schema.members.photoKey });
  if (gone?.photoKey) await afterResponse(() => deleteObject(gone.photoKey!));
  await logAdmin(admin.id, "Removed member", name);
  revalidatePath("/members");
}

// A Build Team member's request for another project (Harel, 2026-12-23): approve it, or refuse it /
// end the access (both take the row away).
export async function approveProjectAccess(memberId: string, robotId: string) {
  const admin = await requireAdmin();
  if (!isUuid(memberId) || !isUuid(robotId)) return;
  await grantAccess(memberId, robotId);
  await logAdmin(admin.id, "Opened a project", await nameOf(memberId), await robotName(robotId));
  revalidatePath("/members");
}

export async function endProjectAccess(memberId: string, robotId: string): Promise<{ error?: string }> {
  const admin = await requireAdmin();
  if (!isUuid(memberId) || !isUuid(robotId)) return {};
  await endAccess(memberId, robotId);
  await logAdmin(admin.id, "Closed a project", await nameOf(memberId), await robotName(robotId));
  revalidatePath("/members");
  return {};
}

// Every member's Onshape panel must sign in again (a shared PC left signed in, a lost laptop).
export async function signOutAllPanels() {
  const admin = await requireAdmin();
  await logAdmin(admin.id, "Signed out every Onshape panel");
  await signOutPanels("all");
}

export async function setMemberTeam(memberId: string, team: Team | null, systemId: string | null) {
  const admin = await requireAdmin();
  if (!isUuid(memberId)) return;
  await saveTeam(memberId, team, systemId);
  await logAdmin(admin.id, "Set team", await nameOf(memberId), team ?? "none");
  revalidatePath("/members");
}

const robotName = async (robotId: string) => (await db.select({ name: schema.robots.name }).from(schema.robots).where(eq(schema.robots.id, robotId)))[0]?.name ?? null;
