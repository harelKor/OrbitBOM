import "server-only";
import { eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db, schema } from "@/db";
import { PANEL_SCOPE_HEADER } from "@/lib/panelScope";
import { isPanelScope, PANEL_COOKIE, readPanelSession } from "@/lib/panelSession";
import { createClient } from "@/lib/supabase/server";

export type SignedInUser = { id: string; email: string; name: string; avatarUrl: string | null };
export type Member = typeof schema.members.$inferSelect;

// The signed-in Google user, or null. Cached per request.
// getClaims verifies the session JWT locally against the project's cached signing keys, so a
// page doesn't wait on a round trip to Supabase Auth (getUser makes one on every call).
export const getUser = cache(async (): Promise<SignedInUser | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.email) return null;
  const meta = claims.user_metadata ?? {};
  return {
    id: claims.sub,
    email: claims.email.toLowerCase(),
    name: meta.full_name ?? meta.name ?? claims.email,
    avatarUrl: meta.avatar_url ?? meta.picture ?? null,
  };
});

// The member signed in with Google or, inside the Onshape panel, with the panel cookie. The panel
// cookie counts only on the panel's own paths (the proxy marks them) and only while its epoch is
// the member's (plan/panel-signin.md).
export const getMember = cache(async (): Promise<Member | null> => {
  const user = await getUser();
  const panel = user ? null : await panelSession();
  if (!user && !panel) return null;
  const [member] = await db
    .select()
    .from(schema.members)
    .where(user ? eq(schema.members.userId, user.id) : eq(schema.members.id, panel!.memberId))
    .limit(1);
  if (!member || (panel && member.panelEpoch !== panel.epoch)) return null;
  return member;
});

// The panel cookie's member and epoch, on a panel path only.
export async function panelSession() {
  if (!isPanelScope((await headers()).get(PANEL_SCOPE_HEADER))) return null;
  return readPanelSession((await cookies()).get(PANEL_COOKIE)?.value);
}

// True when this request is signed in through the Onshape panel's cookie, not Google.
export async function viaPanelCookie(): Promise<boolean> {
  return !(await getUser()) && !!(await getMember());
}

// For pages and actions that need a team member. Signed-out users go to /login, signed-in
// users who are not members yet go to /pending.
export async function requireMember(): Promise<Member> {
  const member = await getMember();
  if (member) return member;
  redirect((await getUser()) ? "/pending" : "/login");
}

export async function requireAdmin(): Promise<Member> {
  const member = await requireMember();
  if (!member.isAdmin) redirect("/");
  return member;
}
