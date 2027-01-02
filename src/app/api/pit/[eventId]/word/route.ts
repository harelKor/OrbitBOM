import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { pitWord } from "@/lib/data/pit";
import { robotClosed } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

// Did anyone tick or change the event's list: asked by an open Pit page every 20 s.
export async function GET(_: Request, { params }: { params: Promise<{ eventId: string }> }) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { eventId } = await params;
  const [event] = isUuid(eventId) ? await db.select({ robotId: schema.pitEvents.robotId }).from(schema.pitEvents).where(eq(schema.pitEvents.id, eventId)) : [];
  if (!event || (event.robotId && (await robotClosed(event.robotId)))) return NextResponse.json({ error: "Unknown event." }, { status: 404 });
  return NextResponse.json({ word: await pitWord(eventId) }, { headers: { "Cache-Control": "no-store" } });
}
