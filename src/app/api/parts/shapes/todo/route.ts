import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { nextShapesJob } from "@/lib/data/partShapes";
import { hasCapability } from "@/lib/mode";
import { storageConfigured } from "@/lib/storage/r2";
import { isUuid } from "@/lib/uuid";

// The next robot whose shapes Scan hasn't read yet, with links to its kept 3D model, for a CAD member's browser
// to read (components/viewer/partShapes.ts). null: nothing left, or not this member's to do. No Onshape calls.
export async function GET(req: Request) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await hasCapability("sync")) || !storageConfigured()) return NextResponse.json(null);
  const search = new URL(req.url).searchParams;
  const robot = search.get("robot");
  const skip = (search.get("skip") ?? "").split(",").filter(isUuid).slice(0, 100);
  return NextResponse.json(await nextShapesJob(robot && isUuid(robot) ? robot : null, skip));
}
