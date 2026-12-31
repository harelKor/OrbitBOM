import { asc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { cachedQuery } from "@/lib/data/cache";

// The team's names and Google pictures, for `<Avatar>` beside a name anywhere (Harel, 2026-12-31).
// Asked once per page load by the browser, never read in the layout; kept in memory until members change.
export async function GET() {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const rows = await cachedQuery(db.select({ name: schema.members.name, picture: schema.members.avatarUrl }).from(schema.members).orderBy(asc(schema.members.name)), ["members"]);
  return NextResponse.json({ people: rows }, { headers: { "Cache-Control": "private, max-age=300" } });
}
