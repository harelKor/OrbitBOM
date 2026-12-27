import { NextResponse } from "next/server";
import { z } from "zod";
import { getMember } from "@/lib/auth";
import { DENIED, hasCapability } from "@/lib/mode";
import { learnLooks, listItemLooks, savePictureLooks } from "@/lib/data/itemLooks";
import { goodLooks, VIEWS } from "@/lib/recognize/looks";

// Scan's looks (lib/recognize/looks.ts). GET: every item's. POST { pictures }: item pictures a member's
// browser has just read; POST { learn }: a part taken from a scan as that item.

const MAX_PICTURES = 40;
const LEARN_LOOKS = 2; // what the camera saw, as it was and on white
const body = z.union([
  z.object({ pictures: z.array(z.object({ itemId: z.uuid(), picture: z.string().min(1).max(300), looks: z.string().refine((s) => goodLooks(s, VIEWS)) })).min(1).max(MAX_PICTURES) }),
  z.object({ learn: z.object({ itemId: z.uuid(), looks: z.string().refine((s) => goodLooks(s, LEARN_LOOKS)) }) }),
]);

export async function GET() {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  return NextResponse.json({ items: await listItemLooks() });
}

export async function POST(req: Request) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await hasCapability("work"))) return NextResponse.json({ error: DENIED.work }, { status: 403 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Those looks can't be read." }, { status: 400 });
  if ("pictures" in parsed.data) return NextResponse.json({ saved: await savePictureLooks(parsed.data.pictures, member.id) });
  return NextResponse.json({ saved: (await learnLooks(parsed.data.learn.itemId, parsed.data.learn.looks, member.id)) ? 1 : 0 });
}
