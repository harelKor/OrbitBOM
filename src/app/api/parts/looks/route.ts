import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getMember } from "@/lib/auth";
import { learnPart, listPartLooks, savePartLooks } from "@/lib/data/partLooks";
import { DENIED, hasCapability } from "@/lib/mode";
import { myAccess } from "@/lib/projectAccess";
import { goodLooks } from "@/lib/recognize/looks";
import { goodViews } from "@/lib/recognize/parts";
import { isUuid } from "@/lib/uuid";

// Scan's looks of BOM parts (lib/recognize/parts.ts). GET ?robot=<id> or ?all=1: the parts and what their shapes
// look like. POST { shapes }: shapes a CAD member's browser has just read off the 3D model; POST { learn }: a
// part someone picked for what the camera saw.

const MAX_SHAPES = 16;
const LEARN_LOOKS = 2; // as it was, and on white
const body = z.union([
  z.object({
    shapes: z
      .array(z.object({ shape: z.string().regex(/^[0-9a-f]{16}$/), size: z.array(z.number().positive().max(100_000)).length(3), looks: z.string().refine(goodViews) }))
      .min(1)
      .max(MAX_SHAPES),
  }),
  z.object({ learn: z.object({ partId: z.uuid(), looks: z.string().refine((s) => goodLooks(s, LEARN_LOOKS)) }) }),
]);

export async function GET(req: Request) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const search = new URL(req.url).searchParams;
  const robotId = search.get("robot");
  if (!search.has("all") && !isUuid(robotId ?? "")) return NextResponse.json({ error: "Which project?" }, { status: 400 });
  const mine = await myAccess();
  const json = JSON.stringify(await listPartLooks(search.has("all") ? null : robotId, mine?.open ?? null));
  // A few MB for a whole robot: a device that has this answer already gets an empty "same as before".
  const etag = `"${createHash("sha1").update(json).digest("base64url")}"`;
  const headers = { ETag: etag, "Cache-Control": "private, no-cache" };
  if (req.headers.get("if-none-match")?.replace(/^W\//, "") === etag) return new Response(null, { status: 304, headers });
  return new Response(json, { headers: { ...headers, "Content-Type": "application/json" } });
}

export async function POST(req: Request) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Those looks can't be read." }, { status: 400 });
  if ("shapes" in parsed.data) {
    if (!(await hasCapability("sync"))) return NextResponse.json({ error: DENIED.sync }, { status: 403 });
    return NextResponse.json({ saved: await savePartLooks(parsed.data.shapes, member.id) });
  }
  if (!(await hasCapability("work"))) return NextResponse.json({ error: DENIED.work }, { status: 403 });
  const mine = await myAccess();
  return NextResponse.json({ saved: (await learnPart(parsed.data.learn.partId, parsed.data.learn.looks, mine?.open ?? null)) ? 1 : 0 });
}
