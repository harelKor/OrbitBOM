import { NextResponse } from "next/server";
import { getMember, panelSession } from "@/lib/auth";
import { signOutPanels } from "@/lib/panelLogin";
import { withPanelCookie } from "@/lib/panelSession";

// The panel's Sign out (SEC-2). Posted from inside Onshape's iframe, so the cookie it deletes is the
// one in Onshape's partition; it also bumps the member's panel epoch, which signs out every other
// panel of theirs (another PC, a stolen cookie).
export async function POST() {
  const session = await panelSession();
  const member = session ? await getMember() : null;
  if (session && member?.id === session.memberId) await signOutPanels(member.id);
  return withPanelCookie(NextResponse.json({ ok: true }), "");
}
