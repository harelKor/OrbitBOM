import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { systemClosed } from "@/lib/projectAccess";
import { loadSystemRelease } from "@/lib/releaseChecks";
import { isUuid } from "@/lib/uuid";

// A system's release checklist at its current BOM version, with who ticked what (a GET, so the
// Release window never waits behind a save).
export async function GET(_: Request, { params }: { params: Promise<{ systemId: string }> }) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { systemId } = await params;
  const found = isUuid(systemId) ? await loadSystemRelease(systemId, !(await systemClosed(systemId))) : null;
  if (!found) return NextResponse.json({ error: "Unknown system." }, { status: 404 });
  return NextResponse.json(found, { headers: { "Cache-Control": "no-store" } });
}
