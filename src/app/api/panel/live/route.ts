import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getMember } from "@/lib/auth";
import { panelLive } from "@/lib/data/panelLive";
import { myAccess } from "@/lib/projectAccess";

// The extension's strip asks what OrbitParts knows about the open tab (src/lib/data/panelLive.ts). It only reads;
// a POST because a big assembly's list of Part Studios is too long for an address. `have`: the word it has.
const OID = /^[0-9a-f]{24}$/;
const Body = z.object({
  did: z.string().regex(OID),
  wvm: z.enum(["w", "v", "m"]),
  wvmid: z.string().regex(OID),
  eid: z.string().regex(OID),
  studios: z.array(z.string().regex(/^[0-9a-f]{24}:[0-9a-f]{24}$/)).max(1000),
  have: z.string().max(40).optional(),
});

export async function POST(request: NextRequest) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Unknown Onshape tab." }, { status: 400 });
  const { studios, have, ...ref } = body.data;
  const live = await panelLive({ baseUrl: "https://cad.onshape.com", ...ref }, studios, (await myAccess())?.open ?? null);
  return NextResponse.json(have && have === live.word ? { word: live.word } : live, { headers: { "Cache-Control": "no-store" } });
}
