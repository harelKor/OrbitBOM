import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import type { ModelKind } from "@/db/schema";
import { getMember } from "@/lib/auth";
import { loadCheckData } from "@/lib/check/store";
import { DENIED, hasCapability } from "@/lib/mode";
import { keptGroupPlan, type GroupPlan, type ModelOwner } from "@/lib/model/build";
import { robotClosed } from "@/lib/projectAccess";
import { imageUrl, storageConfigured } from "@/lib/storage/r2";
import { isUuid } from "@/lib/uuid";
import { draftKey, type CadDraft } from "@/lib/versions/cad";

type Placed = { s: number; k: string; t: number[]; m?: string };

// The Commit window's checks (Harel, 2026-12-31): the owner's part of the model as it is now and as
// the check the member is looking at found it, as file links and placements, with what the Design
// check knows about each part's weight. The browser loads the stored Part Studio files and works out
// new interferences and the weight change itself. Database and signed links only: no Onshape calls.
// ?kind=final|basepart, ?owner=<systemId>|robot, ?draft=<the check's id>.
export async function GET(request: Request, { params }: { params: Promise<{ robotId: string }> }) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await hasCapability("sync"))) return NextResponse.json({ error: DENIED.sync }, { status: 403 });
  const { robotId } = await params;
  const url = new URL(request.url);
  const kind: ModelKind = url.searchParams.get("kind") === "basepart" ? "basepart" : "final";
  const who = url.searchParams.get("owner") ?? "";
  const draftId = url.searchParams.get("draft") ?? "";
  if (!isUuid(robotId) || !isUuid(draftId) || (who !== "robot" && !isUuid(who))) return NextResponse.json({ error: "Unknown check." }, { status: 400 });
  if (await robotClosed(robotId)) return NextResponse.json({ error: "No access" }, { status: 403 });
  if (!storageConfigured()) return NextResponse.json({ error: "File storage isn't set up." }, { status: 404 });
  const owner: ModelOwner = who === "robot" ? { robotId } : { systemId: who };

  const [[row], kept, check] = await Promise.all([
    db
      .select({ payload: schema.onshapeCache.payload })
      .from(schema.onshapeCache)
      .where(and(eq(schema.onshapeCache.key, draftKey(kind, owner)), sql`${schema.onshapeCache.payload}->>'id' = ${draftId}`)),
    keptGroupPlan(robotId, kind, owner),
    loadCheckData(robotId, kind),
  ]);
  const draft = row?.payload as CadDraft | undefined;
  // Committed meanwhile, or another check replaced it: nothing to compare.
  if (!draft || draft.robotId !== robotId) return NextResponse.json({ error: "This check is gone." }, { status: 404 });

  const files: string[] = [];
  const index = new Map<string, number>();
  const place = (plan: GroupPlan | null): Placed[] => {
    if (!plan) return [];
    const sketchJob = plan.sketch?.j;
    const at = plan.jobs.map((j, i) => {
      if (j.sketches || i === sketchJob) return -1;
      let s = index.get(j.key);
      if (s === undefined) index.set(j.key, (s = files.push(j.key) - 1));
      return s;
    });
    return plan.placements.flatMap((p) => (at[p.j] >= 0 ? [{ s: at[p.j], k: p.k, t: p.t }] : []));
  };
  // Under the ids the parts have now; `m`: the one their file holds them under.
  const old = place(kept.plan).map((p) => (draft.ids?.[p.k] ? { ...p, k: draft.ids[p.k], m: p.k.slice(p.k.lastIndexOf(":") + 1) } : p));
  const now = place(draft.plan);
  return NextResponse.json(
    {
      studios: await Promise.all(files.map((k) => imageUrl(k))),
      keys: files,
      old,
      now,
      names: { ...kept.plan?.names, ...draft.plan.names },
      facts: check?.facts ?? {},
      shifts: draft.shifts ?? {},
      ignored: check?.ignored ?? [], // overlaps marked fine on the CAD page
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
