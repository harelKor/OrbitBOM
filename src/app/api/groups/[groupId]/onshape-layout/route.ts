import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { batchLayout, ownPlaces } from "@/lib/fab/batchLayout";
import type { Placement } from "@/lib/fab/layout";
import { pushOnshapeLayout, type LayoutPush } from "@/lib/fab/onshapeLayout";
import { getMode, requireCapability } from "@/lib/mode";
import { onshapeAccount } from "@/lib/onshape/account";
import { logCalls, onshapeClient, OnshapeError } from "@/lib/onshape/client";
import { parseOnshapeUrl } from "@/lib/onshape/url";
import { isUuid } from "@/lib/uuid";

export const maxDuration = 60;

const body = z.object({
  placements: z
    .array(
      z.object({
        partId: z.string().uuid(),
        copy: z.number().int().min(0),
        x: z.number().finite(),
        y: z.number().finite(),
        rotation: z.number().finite(), // degrees about Z
      }),
    )
    .max(500)
    .optional(),
});

// The batches being laid out right now. Pressed again meanwhile (the window closed and reopened, a second
// member), the same run answers both: two at once made two assemblies (2026-12-24).
const running = new Map<string, Promise<LayoutPush>>();

// Onshape Layout: build (or rebuild) the batch's "Batch - <name>" assembly in Onshape with every
// copy flat at its nested place. Without placements, the batch's automatic layout is used.
export async function POST(request: Request, { params }: { params: Promise<{ groupId: string }> }) {
  const member = await requireCapability("work").catch(() => null);
  if (!member) return new NextResponse("Ask an admin to put you on a team (Build or CAD) to make changes.", { status: 403 });
  // The Build Team lays out a lot and has no accounts: it goes through the shared one (Harel, 2026-12-29).
  const account = await onshapeAccount(member, await getMode());
  if (!account.onshapeConnected) return new NextResponse("Connect your Onshape account first (Profile → Connect Onshape).", { status: 403 });
  const { groupId } = await params;
  if (!isUuid(groupId)) return new NextResponse("Unknown batch.", { status: 400 });
  const parsed = body.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return new NextResponse("Bad layout.", { status: 400 });

  let placements = parsed.data.placements;
  if (!placements) {
    const layout = await batchLayout(groupId, account);
    placements = layout ? ownPlaces(layout) : [];
  }
  if (!placements.length) return new NextResponse("No part of this batch has a 3D model to lay out yet.", { status: 400 });

  // The Onshape host (cad.onshape.com or the Enterprise domain) from one of the batch's systems.
  const [host] = await db
    .select({ url: schema.systems.assemblyUrl })
    .from(schema.groupMembers)
    .innerJoin(schema.parts, eq(schema.parts.id, schema.groupMembers.partId))
    .innerJoin(schema.systems, eq(schema.systems.id, schema.parts.systemId))
    .where(eq(schema.groupMembers.groupId, groupId))
    .limit(1);
  const baseUrl = (host?.url && parseOnshapeUrl(host.url)?.baseUrl) || "https://cad.onshape.com";
  let job = running.get(groupId);
  if (!job) {
    const client = onshapeClient(account.id, baseUrl, { flow: "layout" });
    job = pushOnshapeLayout(client, groupId, placements as Placement[]).finally(() => {
      running.delete(groupId);
      logCalls("layout", client);
    });
    running.set(groupId, job);
  }
  try {
    return NextResponse.json(await job);
  } catch (err) {
    if (err instanceof OnshapeError) return new NextResponse(err.message, { status: 502 });
    throw err;
  }
}
