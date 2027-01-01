import { asc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { cachedQuery } from "@/lib/data/cache";

// Who a comment can be for (Harel, 2027-01-01): every member with their team, and who's asking. Asked when a page
// first shows the choice (components/review/ForSelect.tsx).
export async function GET() {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const people = await cachedQuery(db.select({ id: schema.members.id, name: schema.members.name, team: schema.members.team, isMentor: schema.members.isMentor }).from(schema.members).orderBy(asc(schema.members.name)), ["members"]);
  return NextResponse.json({ me: member.id, people }, { headers: { "Cache-Control": "private, max-age=60" } });
}
