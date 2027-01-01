import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { hasCapability } from "@/lib/mode";
import { robotClosed } from "@/lib/projectAccess";
import { presignDownload, storageConfigured } from "@/lib/storage/r2";
import { isUuid } from "@/lib/uuid";

// What the Wiring page's 3D draws: the wires, and where to read the robot's 3D file. Asked by the browser
// once the page is up (a GET, so it doesn't wait behind saves).
export async function GET(_: Request, { params }: { params: Promise<{ robotId: string; wiringId: string }> }) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { robotId, wiringId } = await params;
  const unknown = () => NextResponse.json({ error: "That wiring is gone. Reload the page." }, { status: 404 });
  if (!isUuid(robotId) || !isUuid(wiringId) || (await robotClosed(robotId))) return unknown();
  const { robotWirings: w } = schema;
  const [row] = await db
    .select({ lines: w.lines, key: w.modelKey, shownAt: w.shownAt })
    .from(w)
    .where(and(eq(w.id, wiringId), eq(w.robotId, robotId)));
  if (!row || (!row.shownAt && !(await hasCapability("manage")))) return unknown();
  return NextResponse.json({ lines: row.lines, model: storageConfigured() ? await presignDownload(row.key, "wiring.bin.gz", true, "application/octet-stream") : null }, { headers: { "Cache-Control": "no-store" } });
}
