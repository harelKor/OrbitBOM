import { NextResponse, type NextRequest } from "next/server";
import { getMember } from "@/lib/auth";
import { loadWholeRobot } from "@/lib/data/wholeRobot";
import { robotClosed } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

// The robot's systems and their newest CAD, for the strip's line on the robot's assembly (live/robot/RobotLine.tsx).
// Here and not under /api, as the panel's cookie goes only to /onshape/panel and /api/panel.
export async function GET(request: NextRequest) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const id = request.nextUrl.searchParams.get("robotId") ?? "";
  const robot = isUuid(id) && !(await robotClosed(id)) ? await loadWholeRobot(id) : null;
  if (!robot) return NextResponse.json({ error: "Unknown robot." }, { status: 404 });
  return NextResponse.json(robot, { headers: { "Cache-Control": "no-store" } });
}
