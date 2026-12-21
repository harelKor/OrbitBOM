import { count, lt } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, schema } from "@/db";
import { claimPanelLogin } from "@/lib/panelLogin";
import { hashPanelCode, newPanelToken, newUserCode, PANEL_CODE_LIFETIME_MS, panelSessionValue, withPanelCookie } from "@/lib/panelSession";

const { panelLogins } = schema;

// Anyone may ask for a code (the panel isn't signed in yet), so codes are limited: a few per
// address in the lifetime of a code (kept in this one server process; Caddy sets
// X-Forwarded-For to the caller's address), and a ceiling on the codes waiting at once.
const PER_ADDRESS = 10;
const OPEN_CODES = 100;
const asked = new Map<string, number[]>();

function tooMany(address: string) {
  const since = Date.now() - PANEL_CODE_LIFETIME_MS;
  for (const [a, times] of asked) if (!times.some((t) => t > since)) asked.delete(a);
  const times = (asked.get(address) ?? []).filter((t) => t > since);
  if (times.length >= PER_ADDRESS) return true;
  asked.set(address, [...times, Date.now()]);
  return false;
}

// Device-code sign-in (plan/panel-signin.md): the panel asks for a secret poll token and a short
// code, shows the code, opens /onshape/connect (with no code in it) where the member types it,
// and polls GET with its token until the member has. The approved login is exchanged once for the
// panel cookie.
export async function POST(request: NextRequest) {
  const address = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  const slowDown = () => NextResponse.json({ error: "Too many sign-in codes. Wait a few minutes and try again." }, { status: 429 });
  if (tooMany(address)) return slowDown();
  await db.delete(panelLogins).where(lt(panelLogins.createdAt, new Date(Date.now() - PANEL_CODE_LIFETIME_MS)));
  const [{ open }] = await db.select({ open: count() }).from(panelLogins);
  if (open >= OPEN_CODES) return slowDown();
  const token = newPanelToken();
  // A clash with a waiting code (unique) is all but impossible; try again once if it happens.
  for (let tries = 0; ; tries++) {
    const userCode = newUserCode();
    const [row] = await db.insert(panelLogins).values({ codeHash: hashPanelCode(token), userCode }).onConflictDoNothing().returning();
    if (row) return NextResponse.json({ token, userCode, expiresInMs: PANEL_CODE_LIFETIME_MS });
    if (tries) return slowDown();
  }
}

export async function GET(request: NextRequest) {
  const result = await claimPanelLogin(request.nextUrl.searchParams.get("token") ?? "");
  if (result.state !== "signed-in") return NextResponse.json({ state: result.state });
  return withPanelCookie(NextResponse.json({ state: "signed-in" }), panelSessionValue(result.memberId, result.epoch));
}
