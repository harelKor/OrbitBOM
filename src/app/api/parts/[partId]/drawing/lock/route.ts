import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getMember } from "@/lib/auth";
import { DENIED, hasCapability } from "@/lib/mode";
import { relockDrawing, seeDrawingChange, unlockDrawing } from "@/lib/drawing/lockDb";
import { isUuid } from "@/lib/uuid";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("unlock"), reason: z.string().max(300) }),
  z.object({ action: z.literal("lock") }),
  z.object({ action: z.literal("seen"), changedAt: z.iso.datetime().optional() }),
]);

// A released part's drawing lock (plan/drawing-lock.md): Unlock to edit and Lock again (admins
// and CAD), and the shop's Got it on "Drawing changed after release" (any team member).
export async function POST(request: Request, { params }: { params: Promise<{ partId: string }> }) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { partId } = await params;
  if (!isUuid(partId)) return NextResponse.json({ error: "Unknown part." }, { status: 404 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "That doesn't look right." }, { status: 400 });
  const cap = body.data.action === "seen" ? "work" : "draw";
  if (!(await hasCapability(cap))) return NextResponse.json({ error: DENIED[cap] }, { status: 403 });
  const done =
    body.data.action === "unlock"
      ? await unlockDrawing(partId, { id: member.id, name: member.name }, body.data.reason)
      : body.data.action === "lock"
        ? await relockDrawing(partId)
        : await seeDrawingChange(partId, member.id, body.data.changedAt);
  if (done.error) return NextResponse.json({ error: done.error }, { status: 409 });
  revalidatePath("/robots", "layout");
  return NextResponse.json({ ok: true });
}
