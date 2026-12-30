import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { getMode } from "@/lib/mode";
import { batchLayout } from "@/lib/fab/batchLayout";
import { reportError } from "@/lib/health/appErrors";
import { onshapeAccount } from "@/lib/onshape/account";
import { isUuid } from "@/lib/uuid";

export const maxDuration = 60;

// A Fab batch's Auto Layout: its parts laid flat and the stock on the shelf; the window nests them.
// Reads the 3D meshes already saved in R2; calls Onshape only for a sheet metal part's flat
// pattern the first time (1 call per part revision, src/lib/fab/batchLayout.ts).
export async function GET(_request: Request, { params }: { params: Promise<{ groupId: string }> }) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { groupId } = await params;
  if (!isUuid(groupId)) return NextResponse.json({ error: "Unknown batch." }, { status: 404 });
  try {
    const layout = await batchLayout(groupId, await onshapeAccount(member, await getMode(), { get: true }));
    if (!layout) return NextResponse.json({ error: "Unknown batch." }, { status: 404 });
    return NextResponse.json(layout);
  } catch (err) {
    await reportError("Auto Layout failed", err);
    const reason = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `Auto Layout failed: ${reason.slice(0, 300)}` }, { status: 500 });
  }
}
