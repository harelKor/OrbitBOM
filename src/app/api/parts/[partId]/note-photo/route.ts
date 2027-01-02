import { NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { robotClosed } from "@/lib/projectAccess";
import { imageUrl } from "@/lib/storage/r2";
import { isUuid } from "@/lib/uuid";

const { parts, systems } = schema;

// The photo on a part's note: sends the browser to a freshly signed link, so part lists carry only its key.
export async function GET(_: Request, { params }: { params: Promise<{ partId: string }> }) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { partId } = await params;
  if (!isUuid(partId)) return NextResponse.json({ error: "Unknown part." }, { status: 404 });
  const [part] = await db
    .select({ photo: parts.notePhoto, robotId: sql<string | null>`coalesce(${systems.robotId}, ${parts.robotId})` })
    .from(parts)
    .leftJoin(systems, eq(systems.id, parts.systemId))
    .where(eq(parts.id, partId));
  if (!part?.photo) return NextResponse.json({ error: "No photo." }, { status: 404 });
  if (part.robotId && (await robotClosed(part.robotId))) return NextResponse.json({ error: "This project isn't open to you." }, { status: 403 });
  const url = await imageUrl(part.photo);
  if (!url) return NextResponse.json({ error: "No photo." }, { status: 404 });
  return NextResponse.redirect(url, { headers: { "Cache-Control": "private, no-store" } });
}
