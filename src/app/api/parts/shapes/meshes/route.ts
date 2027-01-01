import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { shapeMeshes } from "@/lib/data/partShapes";
import { MOST_SHAPES } from "@/lib/scan/parts";

// The meshes of the shapes a part on Scan's mat could be: ?s=<shape>,<shape>… A shape is named by its mesh's hash, which
// only the list beside this one gives away.
export async function GET(req: Request) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const shapes = (new URL(req.url).searchParams.get("s") ?? "").split(",").filter((s) => /^[0-9a-f]{16}$/.test(s)).slice(0, MOST_SHAPES);
  return NextResponse.json({ meshes: await shapeMeshes(shapes) }, { headers: { "Cache-Control": "private, max-age=86400" } });
}
