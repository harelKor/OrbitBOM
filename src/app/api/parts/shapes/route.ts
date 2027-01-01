import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getMember } from "@/lib/auth";
import { listPartShapes, savePartShapes } from "@/lib/data/partShapes";
import { DENIED, hasCapability } from "@/lib/mode";
import { myAccess } from "@/lib/projectAccess";
import { MOST_POSES } from "@/lib/scan/parts";

// The shapes of the robots' parts, for Scan's mat (lib/scan/). GET: the parts of the robots in use and the ways each
// shape can lie; ?old=1: of the Old folder's. POST { shapes }: shapes a CAD member's browser has just read off the
// 3D model. Their meshes are beside it (meshes/), a few at a time.

const MAX_SHAPES = 16;
const packed = (most: number) => z.string().min(4).max(most).regex(/^[A-Za-z0-9+/]+={0,2}$/);
const size = z.number().positive().max(100_000);
const pose = z.object({ down: z.tuple([z.number(), z.number(), z.number()]), a: size, b: size, h: size, area: size });
const body = z.object({
  shapes: z
    .array(z.object({ shape: z.string().regex(/^[0-9a-f]{16}$/), size: z.array(size).length(3), poses: z.array(pose).min(1).max(MOST_POSES), skin: packed(20_000), mesh: packed(600_000) }))
    .min(1)
    .max(MAX_SHAPES),
});

export async function GET(req: Request) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const mine = await myAccess();
  const json = JSON.stringify(await listPartShapes(new URL(req.url).searchParams.has("old"), mine?.open ?? null));
  // A few hundred KB: a device that has this answer already gets an empty "same as before".
  const etag = `"${createHash("sha1").update(json).digest("base64url")}"`;
  const headers = { ETag: etag, "Cache-Control": "private, no-cache" };
  if (req.headers.get("if-none-match")?.replace(/^W\//, "") === etag) return new Response(null, { status: 304, headers });
  return new Response(json, { headers: { ...headers, "Content-Type": "application/json" } });
}

export async function POST(req: Request) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await hasCapability("sync"))) return NextResponse.json({ error: DENIED.sync }, { status: 403 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Those shapes can't be read." }, { status: 400 });
  return NextResponse.json({ saved: await savePartShapes(parsed.data.shapes, member.id) });
}
