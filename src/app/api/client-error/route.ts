import { NextResponse } from "next/server";
import { z } from "zod";
import { getMember } from "@/lib/auth";
import { recordBrowserError } from "@/lib/health/appErrors";

// A page crashed in a member's browser (lib/reportCrash.ts). Kept beside the server's own errors, with
// limits of its own (health/appErrors.ts); it always answers the same, as nobody reads the answer.
const MAX_BYTES = 8 * 1024;
const body = z.object({ message: z.string().min(1).max(2000), path: z.string().max(300) });

export async function POST(request: Request) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  // Judged by what it says it holds, so a big one is never read.
  const size = Number(request.headers.get("content-length"));
  if (!(size > 0 && size <= MAX_BYTES)) return NextResponse.json({ error: "Too big." }, { status: 413 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Not a crash report." }, { status: 400 });
  await recordBrowserError(member.id, parsed.data);
  return new NextResponse(null, { status: 204 });
}
