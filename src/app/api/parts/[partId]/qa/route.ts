import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { loadPartQa } from "@/lib/qa/qa";
import { isUuid } from "@/lib/uuid";

// A part's QA checklist as it is now, its own lines and its last QAs: the checklist window and the
// part window's QA row (a GET, so opening it never waits behind a save).
export async function GET(_: Request, { params }: { params: Promise<{ partId: string }> }) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { partId } = await params;
  if (!isUuid(partId)) return NextResponse.json({ error: "Unknown part." }, { status: 404 });
  const qa = await loadPartQa(partId);
  if (!qa) return NextResponse.json({ error: "Unknown part." }, { status: 404 });
  return NextResponse.json(qa, { headers: { "Cache-Control": "no-store" } });
}
