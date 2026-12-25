import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { inPanelScope, panelApiTarget, PANEL_OWN, PANEL_SCOPE_HEADER } from "@/lib/panelScope";
import { panelScopeToken } from "@/lib/panelSession";
import { checkSession, supabaseFetch } from "./session";
import { signInDown } from "./signInDown";

// Paths reachable without signing in.
// /api/mcp checks its own personal token; the Onshape panel shows its own sign-in (and the routes
// it reaches through /api/panel/x/ check the member themselves, as every route does); /api/ready is
// the deploy's and monitors' check and says only whether the site works.
const PUBLIC_PATHS = ["/login", "/auth/", "/invite/", "/api/cron/", "/api/ready", "/api/mcp", "/onshape/panel", "/api/panel/"];
// The public ones that are no use while Supabase doesn't answer: signing in needs it.
const NEEDS_SIGN_IN = ["/login", "/invite/"];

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
  // Under /api/panel only its own three routes and the listed ones exist.
  if (path.startsWith("/api/panel/") && !PANEL_OWN.includes(path) && !panelApiTarget(path)) return NextResponse.json({ error: "Not found." }, { status: 404 });

  // Local dev tools (the 3D sandbox, /dev/viewer) need no sign-in and no Supabase at all; in
  // production they answer 404 themselves and go through the sign-in check like everything else.
  const devTool = /^\/(api\/)?dev\//.test(request.nextUrl.pathname);
  if (devTool && process.env.NODE_ENV !== "production") return NextResponse.next({ request });

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      global: { fetch: supabaseFetch },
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

  const session = await checkSession(supabase.auth);
  const under = (paths: string[]) => paths.some((p) => path === p || path.startsWith(p));
  const isPublic = under(PUBLIC_PATHS);

  // Couldn't check isn't signed out: the cookie stays as it is, and nobody is sent to /login, where
  // the service worker would take it for a sign-out.
  if (session.state === "down" && (!isPublic || under(NEEDS_SIGN_IN))) return signInDown(path);

  if (session.state === "out" && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = path === "/" ? "" : `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }

  return response;
}
