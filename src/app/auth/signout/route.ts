import { NextResponse, type NextRequest } from "next/server";
import { LEGACY_PANEL_COOKIE } from "@/lib/panelSession";
import { createClient } from "@/lib/supabase/server";
import { isSessionCookie } from "@/lib/supabase/session";
import { publicOrigin } from "@/lib/origin";

// The site's sign-out. The Onshape panel has its own (/api/panel/logout, inside Onshape); this only
// drops the panel cookie of before 2026-12-21, which had path /. The service worker sees this POST and
// clears the device (public/sw.js).
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  // Ends the session at Supabase. While Supabase is down this can't, and with an expired session it
  // also leaves the cookie, so the device's own copy goes here whatever it answers: on a shared
  // phone, Sign out must hold (OPS2-6).
  await Promise.race([supabase.auth.signOut().catch(() => {}), new Promise((r) => setTimeout(r, 6000))]);
  const response = NextResponse.redirect(`${publicOrigin(request)}/login`, { status: 303 });
  for (const { name } of request.cookies.getAll()) if (isSessionCookie(name)) response.cookies.set(name, "", { path: "/", maxAge: 0 });
  response.cookies.set(LEGACY_PANEL_COOKIE, "", { httpOnly: true, secure: true, sameSite: "none", partitioned: true, path: "/", maxAge: 0 });
  return response;
}
