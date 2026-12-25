import "server-only";
import { eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db, schema } from "@/db";
import { PANEL_SCOPE_HEADER } from "@/lib/panelScope";
import { isPanelScope, PANEL_COOKIE, readPanelSession } from "@/lib/panelSession";
import { createClient } from "@/lib/supabase/server";
import { checkSession, SignInDownError } from "@/lib/supabase/session";

export type SignedInUser = { id: string; email: string; name: string; avatarUrl: string | null };
export type Member = typeof schema.members.$inferSelect;

// The signed-in Google user, null when signed out, "down" when Supabase was needed to tell and
// didn't answer. Cached per request.
// getClaims verifies the session JWT locally against the project's cached signing keys, so a
// page doesn't wait on a round trip to Supabase Auth (getUser makes one on every call).
const checkUser = cache(async (): Promise<SignedInUser | null | "down"> => {
  const supabase = await createClient();
  const session = await checkSession(supabase.auth);
  if (session.state === "down") return "down";
  const claims = session.state === "in" ? session.claims : null;
  if (!claims?.email) return null;
  const meta = claims.user_metadata ?? {};
  return {
    id: claims.sub,
    email: claims.email.toLowerCase(),
    name: meta.full_name ?? meta.name ?? claims.email,
    avatarUrl: meta.avatar_url ?? meta.picture ?? null,
  };
});

// The signed-in Google user, or null. Throws while it can't be checked (the proxy answers those
// requests itself, so that is rare), so nobody is taken for signed out: the error page says to try
// again, and the service worker shows the page's saved copy.
export async function getUser(): Promise<SignedInUser | null> {
  const user = await checkUser();
  if (user === "down") throw new SignInDownError();
  return user;
}

// The member signed in with Google or, inside the Onshape panel, with the panel cookie. The panel
// cookie counts only on the panel's own paths (the proxy marks them) and only while its epoch is
// the member's (plan/panel-signin.md).
export const getMember = cache(async (): Promise<Member | null> => {
  const found = await checkUser();
  const user = found === "down" ? null : found;
  const panel = user ? null : await panelSession();
  if (!user && !panel) {
    if (found === "down") throw new SignInDownError();
    return null;
  }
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
  const user = await checkUser();
  return (!user || user === "down") && !!(await getMember());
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
