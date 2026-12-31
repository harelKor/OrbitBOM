import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { foundParts } from "@/lib/data/partShapes";
import { myAccess } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

// The cards of the parts Scan found: ?ids=<id>,<id>…
export async function GET(req: Request) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const ids = (new URL(req.url).searchParams.get("ids") ?? "").split(",").filter(isUuid).slice(0, 24);
  const mine = await myAccess();
  return NextResponse.json({ parts: await foundParts(ids, mine?.open ?? null) });
}
