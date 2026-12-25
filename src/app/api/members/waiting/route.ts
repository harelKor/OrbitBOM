import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";

// How many join and project requests wait for an admin: the count beside Members in the left
// panel. Asked by admins' browsers, not read in the layout: join_requests has no change counter
// (lib/data/cache.ts), so the layout would query it on every navigation and save.
export async function GET() {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!member.isAdmin) return NextResponse.json({ error: "Only admins see the requests." }, { status: 403 });
  const [joins, projects] = await Promise.all([
    db.$count(schema.joinRequests, eq(schema.joinRequests.status, "pending")),
    db.$count(schema.projectAccess, eq(schema.projectAccess.granted, false)),
  ]);
  return NextResponse.json({ waiting: joins + projects });
}
