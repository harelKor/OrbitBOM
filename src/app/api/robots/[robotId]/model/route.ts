import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { modelPartsOfRobot } from "@/lib/data/parts";
import { retiredSystems } from "@/lib/data/robots";
import { reportError } from "@/lib/health/appErrors";
import { DENIED, hasCapability } from "@/lib/mode";
import { buildRobotModel, robotModel } from "@/lib/model/build";
import { OnshapeError } from "@/lib/onshape/client";
import { StorageNotConfiguredError } from "@/lib/storage/r2";
import { isUuid } from "@/lib/uuid";
import type { BuildKind } from "@/lib/model/build";

// ?model=basepart: the robot's Basepart model (Harel, 2026-11-12); ?model=bom: its BOM model (each
// system at its BOM version, Harel 2026-11-18; the Final until it's built); else its Final.
const kindOf = (url: URL): BuildKind => {
  const m = url.searchParams.get("model");
  return m === "basepart" || m === "bom" ? m : "final";
};

// Fluid compute lets a Hobby function run up to 300 s; new Part Studio exports stop starting
// after 150 s so the slowest one still finishes inside the limit.
export const maxDuration = 300;

// The robot's 3D model for the dashboard viewer: placements plus short-lived mesh links.
// ?system= (a system page) sends only that subsystem's part; ?model=basepart the Basepart model.
// ?spread=1: a whole view; on a Prototypes entry its standalone prototypes stand beside the main
// assemblies (Harel, 2026-12-20, lib/model/spread.ts). Views that line the model up with saved
// versions or pictures leave it out.
// ?inuse=1: without the retired prototypes (the dashboard; the CAD and Assembly pages keep their
// comments and steps, so they keep the parts too).
// Reads the database only; Onshape is called by POST.
export async function GET(request: Request, { params }: { params: Promise<{ robotId: string }> }) {
  if (!(await getMember())) return new NextResponse("Sign in first.", { status: 401 });
  const { robotId } = await params;
  if (!isUuid(robotId)) return new NextResponse("Not found", { status: 404 });
  const url = new URL(request.url);
  const system = url.searchParams.get("system");
  const out = url.searchParams.get("inuse") === "1" ? await retiredSystems(robotId) : undefined;
  // ?parts=1: also the BOM parts by model key, for a view with no cards on its page.
  const [model, parts] = await Promise.all([
    robotModel(robotId, system && isUuid(system) ? system : undefined, kindOf(url), url.searchParams.get("spread") === "1", out),
    url.searchParams.get("parts") ? modelPartsOfRobot(robotId) : undefined,
  ]);
  return NextResponse.json({ model, parts });
}

// One build step of the model on the member's Onshape account; the viewer calls again while
// the answer says "working".
export async function POST(request: Request, { params }: { params: Promise<{ robotId: string }> }) {
  const started = Date.now();
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await hasCapability("sync"))) return NextResponse.json({ error: DENIED.sync }, { status: 403 });
  const { robotId } = await params;
  if (!isUuid(robotId)) return NextResponse.json({ error: "Unknown robot." }, { status: 404 });
  if (!member.onshapeConnected) {
    return NextResponse.json({ error: "Connect your Onshape account first (Profile → Connect Onshape)." }, { status: 403 });
  }
  try {
    return NextResponse.json(await buildRobotModel(robotId, member.id, started + 150_000, kindOf(new URL(request.url))));
  } catch (err) {
    if (err instanceof OnshapeError || err instanceof StorageNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    // Anything else (storage, database, an unexpected Onshape answer): show the reason so it
    // can be fixed, and keep the details in the function log.
    await reportError("3D model build failed", err);
    const reason = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `The 3D export failed: ${reason.slice(0, 300)}` }, { status: 500 });
  }
}
