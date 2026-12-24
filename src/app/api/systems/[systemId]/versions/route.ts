import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { systemClosed } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";
import { listVersions } from "@/lib/versions/history";

// The Versions window's list, read when it opens (a GET, so it never waits behind a save). System
// pages sent it with every view: 0.1 MB from the database each time, for a window rarely opened.
export async function GET(_: Request, { params }: { params: Promise<{ systemId: string }> }) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { systemId } = await params;
  if (!isUuid(systemId)) return NextResponse.json({ error: "Unknown system." }, { status: 404 });
  if (await systemClosed(systemId)) return NextResponse.json({ error: "No access" }, { status: 403 });
  return NextResponse.json(await listVersions(systemId), { headers: { "Cache-Control": "no-store" } });
}
