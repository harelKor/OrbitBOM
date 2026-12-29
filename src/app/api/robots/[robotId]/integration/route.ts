import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { loadRobotNumbers } from "@/lib/data/integration";
import { robotClosed } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

// The Integration board's numbers (CAD page, Harel 2026-12-29): a GET, so an open board can ask again
// without waiting behind a save. Database only, no Onshape calls.
export async function GET(_: Request, { params }: { params: Promise<{ robotId: string }> }) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { robotId } = await params;
  const found = isUuid(robotId) && !(await robotClosed(robotId)) ? await loadRobotNumbers(robotId) : null;
  if (!found) return NextResponse.json({ error: "Unknown robot." }, { status: 404 });
  return NextResponse.json(found, { headers: { "Cache-Control": "private, no-store" } });
}
