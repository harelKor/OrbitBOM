import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { inPanelScope, panelApiTarget, PANEL_SCOPE_HEADER, PANEL_VIA } from "@/lib/panelScope";
import { panelScopeToken } from "@/lib/panelSession";

// Paths reachable without signing in.
// /api/mcp checks its own personal token; the Onshape panel shows its own sign-in (and the routes
// it reaches through /api/panel/x/ check the member themselves, as every route does); /api/ready is
// the deploy's and monitors' check and says only whether the site works.
const PUBLIC_PATHS = ["/login", "/auth/", "/invite/", "/api/cron/", "/api/ready", "/api/mcp", "/onshape/panel", "/api/panel/"];

// Refreshes the Supabase session cookie on every request and sends signed-out visitors to /login.
// Membership (member, pending, admin) is checked by the pages themselves, against the database.
export async function updateSession(request: NextRequest) {
  // The Onshape panel's cookie counts only on its own paths (plan/panel-signin.md): mark those for
  // getMember, after dropping whatever mark the client sent.
  const path = request.nextUrl.pathname;
  request.headers.delete(PANEL_SCOPE_HEADER);
  const scope = inPanelScope(path) ? panelScopeToken() : null;
  if (scope) request.headers.set(PANEL_SCOPE_HEADER, scope);
  // The shared API routes the panel calls, reached under /api/panel/x/ where its cookie goes. Only
  // the listed ones pass; next.config.ts's beforeFiles rewrite then maps them to /api/<route>
  // inside the server. Not NextResponse.rewrite here: behind Caddy request.nextUrl says
  // https://localhost:3000 while Next listens on 127.0.0.1, so Next took the rewrite for another
  // site and proxied it over HTTPS to its own plain-HTTP port, and every panel call failed with
  // a 500 (Harel, 2026-12-21).
  if (path.startsWith(PANEL_VIA) && !panelApiTarget(path)) return NextResponse.json({ error: "Not found." }, { status: 404 });

  // Local dev tools (the 3D sandbox, /dev/viewer) need no sign-in and no Supabase at all; in
  // production they answer 404 themselves and go through the sign-in check like everything else.
  const devTool = /^\/(api\/)?dev\//.test(request.nextUrl.pathname);
  if (devTool && process.env.NODE_ENV !== "production") return NextResponse.next({ request });

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
          Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
        },
      },
    },
  );

  const { data } = await supabase.auth.getClaims();
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(p));

  if (!data?.claims && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = path === "/" ? "" : `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }

  return response;
}
