import { NextResponse } from "next/server";
import { machineName } from "@/config/machines";
import { getMember } from "@/lib/auth";
import { listCollision } from "@/lib/data/parts";
import { isUuid } from "@/lib/uuid";
import type { CollisionPart } from "@/components/bom/Collision";

// The parts that share this part's number, for the Name collision window. A database read only.
export async function GET(_request: Request, { params }: { params: Promise<{ partId: string }> }) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { partId } = await params;
  if (!isUuid(partId)) return NextResponse.json({ error: "Unknown part." }, { status: 404 });
  const parts = (await listCollision(partId)).map(
    (p): CollisionPart => ({
      id: p.id,
      systemId: p.systemId,
      name: p.displayName ?? p.onshapeName ?? "Unnamed part",
      thumbUrl: p.thumbUrl,
      status: p.status,
      quantity: p.quantity,
      material: p.material,
      machine: p.process1 ? machineName(p.process1) : null,
      onshape: p.onshape,
      dismissed: !!p.dismissedAt,
    }),
  );
  return NextResponse.json({ parts });
}
