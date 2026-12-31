import { NextResponse } from "next/server";
import { z } from "zod";
import { getMember } from "@/lib/auth";
import { pickScan, saveScan } from "@/lib/data/scans";
import { newScanSchema, pickedSchema } from "@/lib/scan/record";

// Every scan is kept (lib/scan/record.ts). POST { way, read, offered, photo }: one was answered, back comes its id;
// PATCH { id, picked }: what was pressed for it.

const patch = z.object({ id: z.uuid(), picked: pickedSchema });

export async function POST(req: Request) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const parsed = newScanSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "That scan can't be read." }, { status: 400 });
  return NextResponse.json({ id: await saveScan(parsed.data, member.id) });
}

export async function PATCH(req: Request) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const parsed = patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "That pick can't be read." }, { status: 400 });
  return NextResponse.json({ saved: await pickScan(parsed.data.id, parsed.data.picked, member.id) });
}
