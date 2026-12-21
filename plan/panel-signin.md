# Onshape panel sign-in rework (SEC-1, SEC-2), 2026-12-21

Audit: `plan/audit-2026-12-20.md` §1.5, detail in `plan/audit-2026-11-25.md` SEC-1 / SEC-2.

## What was wrong

- One approved click on `/onshape/connect?code=<anyone's code>` handed the code's owner a 60-day
  cookie for the approving member (phishing: the attacker makes the code, the member clicks).
- The cookie (`orbit_panel`, path `/`) was accepted by `getMember()` on every page, action and route.
- Nothing could revoke it short of deleting the member or rotating `ONSHAPE_TOKEN_KEY`.
- The panel never said who was signed in and had no sign-out.

## What it does now

1. **Typed device code.** The panel's Sign in asks `POST /api/panel/login` for two things: a long
   secret poll token (kept by the panel, never shown) and a short code (`K7PQ-4XWM`, 8 letters from an
   alphabet with no 0/O/1/I/L) shown big in the panel. The popup opens `/onshape/connect` with **no
   code in the URL**; the member, signed in with Google there, types the code the panel shows. Only
   then is the login row given the member's id. The panel polls with its secret token and swaps the
   approved row for the cookie once. A link sent by someone else carries nothing to approve; the page
   says to type only a code shown in your own Onshape panel. Wrong codes are counted per member (10
   per 10 minutes, in memory) so the short code can't be guessed.
2. **Revocable.** `members.panel_epoch` (integer, 0) is inside the signed cookie
   (`memberId.epoch.exp.mac`). `getMember()` already reads the member row, so a cookie whose epoch
   isn't the row's is refused with no extra query. Bumped by: the panel's Sign out (all of that
   member's panels), an admin's "Sign out all Onshape panels" on Members (every member), and a
   removed member's row is gone (a member who rejoins gets a new id).
3. **Scoped.** The new cookie `orbit_panel_session` is set twice, path `/onshape/panel` and path
   `/api/panel`, so the browser sends it nowhere else. The server accepts it only there too:
   `src/proxy.ts` strips any incoming `x-orbit-panel-scope` header and sets it (an HMAC from
   `ONSHAPE_TOKEN_KEY`, so it can't be forged even on a path the proxy skips) only for those paths;
   `getMember()` reads the panel cookie only when the header is there. `/onshape/connect` is Google
   only. The old `orbit_panel` cookie is ignored and deleted at sign-in / sign-out.
4. **The API routes the panel's shared components call** (3D model, pictures, previews, update
   cost, sketches, snips…) are reached as `/api/panel/x/<route>`: a small client patch in the
   panel's layout (`PanelFetch`) rewrites same-origin `fetch("/api/…")` on panel pages, and the proxy
   rewrites `/api/panel/x/<route>` back to `/api/<route>`, only for an allowlist
   (`PANEL_API` in `src/lib/panelScope.ts`; anything else answers 404 there). Server actions post to
   the page's own URL (`/onshape/panel/…`), so they need nothing.
5. **"Signed in as <name> · Sign out"** at the top of every panel page; Sign out is
   `POST /api/panel/logout` from inside the iframe (so it clears the cookie in Onshape's partition)
   and bumps the epoch.

Members signed in to the panel before this sign in once more (the old cookie is no longer read).
Lifetime stays 60 days (the tutorial says so); revocation is what was missing.
