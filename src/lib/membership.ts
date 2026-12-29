import "server-only";
import { and, eq, gt, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Team } from "@/config/teams";
import type { Member, SignedInUser } from "@/lib/auth";
import { pushJoinRequestLater } from "@/lib/push/events";

export const INVITE_COOKIE = "orbit_invite";
export const INVITE_TTL_DAYS = 7;

// Emails that become admins on first sign-in (comma-separated ADMIN_EMAILS). This is how the
// first admin gets in; everyone else joins through an invite link or an approved join request.
export function isBootstrapAdmin(email: string, adminEmails = process.env.ADMIN_EMAILS ?? "") {
  return adminEmails
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(email.toLowerCase());
}

async function findMember(userId: string) {
  const [member] = await db
    .select()
    .from(schema.members)
    .where(eq(schema.members.userId, userId))
    .limit(1);
  return member ?? null;
}

async function createAdmin(user: SignedInUser): Promise<Member> {
  const [member] = await db
    .insert(schema.members)
    .values({
      userId: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      isAdmin: true,
    })
    .onConflictDoUpdate({ target: schema.members.userId, set: { name: user.name } })
    .returning();
  await db.delete(schema.joinRequests).where(eq(schema.joinRequests.userId, user.id));
  return member;
}

// Uses an invite token if it is valid and unused. Returns the new member, or null.
export async function redeemInvite(user: SignedInUser, token: string): Promise<Member | null> {
  return db.transaction(async (tx) => {
    const [invite] = await tx
      .update(schema.invites)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(schema.invites.token, token),
          isNull(schema.invites.usedAt),
          gt(schema.invites.expiresAt, new Date()),
        ),
      )
      .returning();
    if (!invite) return null;
    const [member] = await tx
      .insert(schema.members)
      .values({ userId: user.id, email: user.email, name: user.name, avatarUrl: user.avatarUrl })
      .onConflictDoUpdate({ target: schema.members.userId, set: { name: user.name } })
      .returning();
    await tx
      .update(schema.invites)
      .set({ usedBy: member.id })
      .where(eq(schema.invites.token, token));
    await tx.delete(schema.joinRequests).where(eq(schema.joinRequests.userId, user.id));
    return member;
  });
}

// Called after every Google sign-in. Returns the member, or null when the user now waits on a
// join request.
export async function resolveMembership(
  user: SignedInUser,
  inviteToken?: string,
): Promise<Member | null> {
  const existing = await findMember(user.id);
  if (existing) return existing;

  if (isBootstrapAdmin(user.email)) return createAdmin(user);

  if (inviteToken) {
    const member = await redeemInvite(user, inviteToken);
    if (member) return member;
  }

  // Admins are told once, when the request is made; signing in again (or after a Deny) isn't news.
  const made = await db
    .insert(schema.joinRequests)
    .values({ userId: user.id, email: user.email, name: user.name, avatarUrl: user.avatarUrl })
    .onConflictDoNothing()
    .returning({ userId: schema.joinRequests.userId });
  if (made.length) pushJoinRequestLater(user.id, user.name);
  return null;
}

// Lets someone in on a team, in one write: a member with no team is read-only (Harel, 2026-12-24).
// Taking the request away first means two admins' taps can't both count, and someone who is
// already a member (an invite, an admin) keeps the row they have.
export async function approveJoinRequest(userId: string, team: Team): Promise<void> {
  await db.transaction(async (tx) => {
    const [request] = await tx.delete(schema.joinRequests).where(eq(schema.joinRequests.userId, userId)).returning();
    if (!request) return;
    await tx
      .insert(schema.members)
      .values({ userId: request.userId, email: request.email, name: request.name, avatarUrl: request.avatarUrl, team })
      .onConflictDoNothing({ target: schema.members.userId });
  });
}

// Everyone who was waiting on the page, in one go: a briefing brings twenty at once. Only the ones the
// admin saw and nobody has answered since; returns how many came in.
export async function approveJoinRequests(userIds: string[], team: Team): Promise<number> {
  if (!userIds.length) return 0;
  return db.transaction(async (tx) => {
    const requests = await tx
      .delete(schema.joinRequests)
      .where(and(inArray(schema.joinRequests.userId, userIds), eq(schema.joinRequests.status, "pending")))
      .returning();
    if (!requests.length) return 0;
    const made = await tx
      .insert(schema.members)
      .values(requests.map((r) => ({ userId: r.userId, email: r.email, name: r.name, avatarUrl: r.avatarUrl, team })))
      .onConflictDoNothing({ target: schema.members.userId })
      .returning({ id: schema.members.id });
    return made.length;
  });
}
