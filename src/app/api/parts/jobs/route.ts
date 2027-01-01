import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { jobsOf } from "@/lib/data/drawingJobs";
import { isUuid } from "@/lib/uuid";

const MOST = 120;

// What these parts' drawings ask of whoever makes them: ?ids=a,b,c (lib/drawing/jobs.ts).
export async function GET(req: Request) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const ids = (new URL(req.url).searchParams.get("ids") ?? "").split(",").filter(isUuid).slice(0, MOST);
  return NextResponse.json(await jobsOf(ids));
}
