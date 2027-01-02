import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { cachedQuery } from "@/lib/data/cache";
import { getObject } from "@/lib/storage/r2";
import { isUuid } from "@/lib/uuid";

// A member's own picture (lib/members/photo.ts), for signed-in members only. The browser keeps it: the
// address changes with the picture.
export async function GET(_: Request, { params }: { params: Promise<{ memberId: string }> }) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { memberId } = await params;
  if (!isUuid(memberId)) return new NextResponse(null, { status: 404 });
  const [m] = await cachedQuery(db.select({ key: schema.members.photoKey }).from(schema.members).where(eq(schema.members.id, memberId)), ["members"]);
  const file = m?.key ? await getObject(m.key) : null;
  if (!file) return new NextResponse(null, { status: 404 });
  return new NextResponse(await file.arrayBuffer(), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" } });
}
