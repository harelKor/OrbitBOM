import { NextResponse, type NextRequest } from "next/server";
import { getMember } from "@/lib/auth";
import { loadNeighbours } from "@/lib/data/neighbours";
import { robotClosed } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

// The robot's other systems, to draw round the open one inside Onshape (src/app/onshape/panel/live/neighbours).
// ?robot=, and &basepart=<systemId>|robot when the open tab is a Basepart. It only reads, and never calls Onshape.
export async function GET(request: NextRequest) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const robotId = request.nextUrl.searchParams.get("robot") ?? "";
  const base = request.nextUrl.searchParams.get("basepart");
  if (!isUuid(robotId) || (base && base !== "robot" && !isUuid(base))) return NextResponse.json({ error: "Unknown robot." }, { status: 400 });
  if (await robotClosed(robotId)) return NextResponse.json({ error: "No access" }, { status: 403 });
  return NextResponse.json(await loadNeighbours(robotId, base ? { systemId: base === "robot" ? null : base } : null), { headers: { "Cache-Control": "private, no-store" } });
}
