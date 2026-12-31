"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { canPick, choicesOf, isPushKind, kindsOf } from "@/config/push";
import type { Team } from "@/config/teams";
import { requireAdmin, requireMember } from "@/lib/auth";
import { createMcpToken } from "@/lib/mcp/tokens";
import { renameMember } from "@/lib/memberName";
import { sendPush } from "@/lib/push/send";
import { allowMoreToday, disconnect } from "@/lib/onshape/client";
import { RefusedError } from "@/lib/refused";
import { saveTeam } from "@/lib/teams";
import { isUuid } from "@/lib/uuid";

export async function disconnectOnshape() {
  const member = await requireMember();
  await disconnect(member.id);
  // Connecting again later doesn't share it by itself.
  await db.update(schema.members).set({ sharesOnshape: false }).where(eq(schema.members.id, member.id));
  revalidatePath("/profile");
}

// An admin lets members with no Onshape account use theirs (lib/onshape/account.ts), or stops it.
// Only ever their own account.
export async function shareOnshape(on: boolean) {
  const member = await requireAdmin();
  if (on && !member.onshapeConnected) throw new RefusedError("Connect your Onshape account first (Profile → Connect Onshape).");
  await db.update(schema.members).set({ sharesOnshape: on }).where(eq(schema.members.id, member.id));
  revalidatePath("/profile");
}

// Admins, on a day the team needs more Onshape calls than its share (Harel, 2026-12-25).
export async function allowMoreOnshapeCalls() {
  await requireAdmin();
  await allowMoreToday();
  revalidatePath("/profile");
}

export async function createMcpTokenAction(label: string): Promise<{ token: string }> {
  const member = await requireMember();
  const token = await createMcpToken(member.id, label.trim().slice(0, 60) || null);
  revalidatePath("/profile");
  return { token };
}

export async function revokeMcpToken(tokenId: string) {
  const member = await requireMember();
  if (!isUuid(tokenId)) return;
  await db
    .delete(schema.mcpTokens)
    .where(and(eq(schema.mcpTokens.id, tokenId), eq(schema.mcpTokens.memberId, member.id)));
  revalidatePath("/profile");
}

// The member's own display name, shown across the app (Google's name until they change it). Their
// batches come along.
export async function renameSelf(name: string): Promise<{ error?: string }> {
  const member = await requireMember();
  const clean = name.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!clean) return { error: "Enter a name." };
  await renameMember(member.id, clean);
  revalidatePath("/", "layout");
  return {};
}

// The member's own team and, for CAD Team, their subsystem. Only admins change it here;
// everyone else's team is set by an admin on /members.
export async function setOwnTeam(team: Team | null, systemId: string | null) {
  const member = await requireMember();
  if (!member.isAdmin) throw new RefusedError("Only an admin can change your team.");
  await saveTeam(member.id, team, systemId);
  // The team is the member's mode, so every page's controls change with it.
  revalidatePath("/", "layout");
}

// One notification switched on or off (Profile → Notifications, plan/web-push.md). Only that kind is
// saved as the member's own choice; the rest follow the defaults (choicesOf). One they can't pick is
// left alone, so a stale page can't turn on another role's.
export async function setPushKind(kind: string, on: boolean): Promise<{ error?: string }> {
  const member = await requireMember();
  if (isPushKind(kind) && canPick(kind, member)) {
    const pushChoices = { ...choicesOf(member), [kind]: !!on };
    await db.update(schema.members).set({ pushChoices, pushKinds: kindsOf({ ...member, pushChoices }) }).where(eq(schema.members.id, member.id));
  }
  revalidatePath("/profile");
  return {};
}

// A test notification to every device of the member's own.
export async function sendTestPush(): Promise<{ error?: string; sent?: number }> {
  const member = await requireMember();
  const r = await sendPush({ member: member.id }, { title: "OrbitParts", body: "Notifications work on this device", url: "/profile", tag: "test" });
  if (!r.sent) return { error: r.failed ? "The push service refused it. Turn notifications off and on again." : "No device of yours has notifications on." };
  return { sent: r.sent };
}
