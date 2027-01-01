import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getMember } from "@/lib/auth";
import { linksAnswer, saveLinks } from "@/lib/data/onshapeLinks";
import { hasCapability } from "@/lib/mode";
import { myAccess } from "@/lib/projectAccess";

// The extension sends what the open document takes from others (read through the member's own Onshape page), and gets
// back who takes from it and what OrbitParts knows about its sources (lib/data/onshapeLinks.ts). The member's page is
// believed about Onshape, so only the CAD Team's and admins' lists are kept; `links` left out: nothing is.
const OID = z.string().regex(/^[0-9a-f]{24}$/);
const text = z.string().max(300);
const Body = z.object({
  did: OID,
  wid: OID,
  docName: text,
  links: z
    .array(z.object({ eid: OID, featureId: z.string().min(1).max(120), tab: text, name: text, kind: z.enum(["derive", "assembly"]), did: OID, srcEid: OID, vid: OID.nullable(), version: text.nullable(), parts: z.array(text).max(400) }))
    .max(1000)
    .optional(),
});

export async function POST(request: NextRequest) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Unknown Onshape document." }, { status: 400 });
  const { links, ...ws } = body.data;
  const can = member.isAdmin || (await hasCapability("sync")) || (await hasCapability("shape"));
  // A feature is one row; the same twice is somebody's mistake, not a failed save.
  if (links && can) await saveLinks(member.id, ws, [...new Map(links.map((l) => [`${l.eid} ${l.featureId}`, l])).values()]);
  return NextResponse.json(await linksAnswer(ws, can, (await myAccess())?.open ?? null), { headers: { "Cache-Control": "no-store" } });
}
