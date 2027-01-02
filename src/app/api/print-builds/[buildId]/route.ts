import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { printerName } from "@/lib/print/buildStore";
import { objectExists, presignDownload, storageConfigured } from "@/lib/storage/r2";
import { isUuid } from "@/lib/uuid";

// Claude's build of a 3D Printing pack, as the project Bambu Studio opens or the plates for Eiger: a short-lived link to it.
export async function GET(_request: Request, { params }: { params: Promise<{ buildId: string }> }) {
  if (!(await getMember())) return new NextResponse("Sign in first.", { status: 401 });
  const { buildId } = await params;
  if (!isUuid(buildId) || !storageConfigured()) return new NextResponse("Not found", { status: 404 });
  const { printBuilds, partGroups } = schema;
  const [b] = await db.select({ key: printBuilds.fileKey, printer: printBuilds.printer, pack: partGroups.name, machine: partGroups.machine }).from(printBuilds).innerJoin(partGroups, eq(partGroups.id, printBuilds.groupId)).where(eq(printBuilds.id, buildId));
  // A newer build took its place, or a backup brought back one whose file is gone.
  if (!b || !(await objectExists(b.key))) return new NextResponse("This build isn't there any more. Reload the page.", { status: 404 });
  return NextResponse.redirect(await presignDownload(b.key, `${b.pack} ${printerName(b.machine, b.printer)}${b.key.slice(b.key.lastIndexOf("."))}`, false));
}
