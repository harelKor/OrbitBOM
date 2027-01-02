import { NextResponse } from "next/server";
import { stepChanges } from "@/lib/assembly/drawnSave";
import { getMember } from "@/lib/auth";
import { loadAssembly } from "@/lib/data/assembly";
import { hasCapability } from "@/lib/mode";
import { robotClosed } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

// What CAD changed in each step since its pictures were drawn, for who writes steps (lib/assembly/drawnSave.ts).
// Apart from the page, which needn't wait for it. A POST: a step with nothing to compare with is kept as it is now.
export async function POST(_request: Request, { params }: { params: Promise<{ robotId: string }> }) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await hasCapability("instruct"))) return NextResponse.json({ error: "Only the CAD Team." }, { status: 403 });
  const { robotId } = await params;
  if (!isUuid(robotId) || (await robotClosed(robotId))) return NextResponse.json({ error: "Unknown robot." }, { status: 404 });
  return NextResponse.json({ steps: await stepChanges(robotId, await loadAssembly(robotId, { drafts: true })) });
}
