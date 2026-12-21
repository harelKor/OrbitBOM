import { NextResponse, type NextRequest } from "next/server";
import { LEGACY_PANEL_COOKIE } from "@/lib/panelSession";
import { createClient } from "@/lib/supabase/server";
import { publicOrigin } from "@/lib/origin";

// The site's sign-out. The Onshape panel has its own (/api/panel/logout, inside Onshape); this only
// drops the panel cookie of before 2026-12-21, which had path /.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  await supabase.auth.signOut();
  const response = NextResponse.redirect(`${publicOrigin(request)}/login`, { status: 303 });
  response.cookies.set(LEGACY_PANEL_COOKIE, "", { httpOnly: true, secure: true, sameSite: "none", partitioned: true, path: "/", maxAge: 0 });
  return response;
}
