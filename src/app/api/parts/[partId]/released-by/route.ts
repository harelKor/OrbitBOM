import { NextResponse } from "next/server";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { robotClosed } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

const { parts, partHistory, members, systems } = schema;

// Who released a part, for the corner of its 3D view (Harel, 2027-01-02): a made part's newest release
// locked its state (versions/release.ts); a bought one only took the status. A part put back to Released
// from the shop's pages wasn't released by whoever did that, so those count only when there's no other.
export async function GET(_: Request, { params }: { params: Promise<{ partId: string }> }) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { partId } = await params;
  if (!isUuid(partId)) return NextResponse.json({ error: "Unknown part." }, { status: 404 });
  const [part] = await db
    .select({ robotId: sql<string | null>`coalesce(${systems.robotId}, ${parts.robotId})` })
    .from(parts)
    .leftJoin(systems, eq(systems.id, parts.systemId))
    .where(eq(parts.id, partId));
  if (!part) return NextResponse.json({ error: "Unknown part." }, { status: 404 });
  if (part.robotId && (await robotClosed(part.robotId))) return NextResponse.json({ error: "This project isn't open to you." }, { status: 403 });
  const [row] = await db
    .select({ name: members.name, picture: members.avatarUrl, at: partHistory.at })
    .from(partHistory)
    .innerJoin(members, eq(members.id, partHistory.memberId))
    .where(and(eq(partHistory.partId, partId), eq(partHistory.field, "designState"), sql`${partHistory.newValue} #>> '{}' = 'Released'`))
    .orderBy(sql`coalesce(${partHistory.page}, '') ~ '/(fab|groups|factory|printing)'`, desc(partHistory.at))
    .limit(1);
  return NextResponse.json({ by: row ?? null }, { headers: { "Cache-Control": "private, max-age=30" } });
}
