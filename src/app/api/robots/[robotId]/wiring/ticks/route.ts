import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { listTicks } from "@/lib/data/wiring";
import { robotClosed } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

// What's done on the robot, asked by an open Wiring page now and then: several people wire at once.
export async function GET(_: Request, { params }: { params: Promise<{ robotId: string }> }) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { robotId } = await params;
  if (!isUuid(robotId) || (await robotClosed(robotId))) return NextResponse.json({ error: "Unknown robot." }, { status: 404 });
  return NextResponse.json({ ticks: await listTicks(robotId) }, { headers: { "Cache-Control": "no-store" } });
}
