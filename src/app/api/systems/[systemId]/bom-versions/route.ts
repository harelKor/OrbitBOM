import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { bomModelRef } from "@/lib/model/build";
import { parseOnshapeUrl } from "@/lib/onshape/url";
import { systemClosed } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";
import { versionLabel } from "@/lib/versions/label";

const { systems, systemVersions } = schema;

// The system page 3D's "Since BOM V…" picker (Harel, 2026-12-31): the system's BOM versions, newest
// first, each with the Onshape state its 3D model was read at (null: another document's, so no kept
// model of it). Read when the picker is pressed; database only.
export async function GET(_: Request, { params }: { params: Promise<{ systemId: string }> }) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { systemId } = await params;
  if (!isUuid(systemId)) return NextResponse.json({ error: "Unknown system." }, { status: 404 });
  if (await systemClosed(systemId)) return NextResponse.json({ error: "No access" }, { status: 403 });
  const [[system], rows] = await Promise.all([
    db.select({ url: systems.assemblyUrl, currentVersionId: systems.currentVersionId }).from(systems).where(eq(systems.id, systemId)),
    db
      .select({ id: systemVersions.id, seq: systemVersions.seq, onshapeRef: systemVersions.onshapeRef })
      .from(systemVersions)
      .where(and(eq(systemVersions.systemId, systemId), eq(systemVersions.state, "committed")))
      .orderBy(desc(systemVersions.seq)),
  ]);
  if (!system) return NextResponse.json({ error: "Unknown system." }, { status: 404 });
  const asm = system.url ? parseOnshapeUrl(system.url) : null;
  const currentId = system.currentVersionId ?? rows[0]?.id ?? null;
  return NextResponse.json(
    { versions: rows.map((v) => ({ id: v.id, label: versionLabel(v), ref: asm ? bomModelRef(v.onshapeRef, asm.did) : null, current: v.id === currentId })) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
