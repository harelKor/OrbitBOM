import { NextResponse, type NextRequest } from "next/server";
import { cronAllowed } from "@/lib/cron";
import { pushEvening } from "@/lib/push/events";
import { reportError } from "@/lib/health/appErrors";

export const dynamic = "force-dynamic";

// Every evening, from the server's orbitparts-evening timer (deploy/setup.sh): each Build Team member
// hears how many parts wait for their machines (Harel, 2026-12-31). A failure answers 500, so the timer
// tries again; whoever was already told that day isn't told twice.
export async function GET(request: NextRequest) {
  if (!cronAllowed(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, ...(await pushEvening()) });
  } catch (err) {
    await reportError("Evening notifications failed", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
