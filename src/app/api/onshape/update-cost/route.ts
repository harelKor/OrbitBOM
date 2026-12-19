import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { DENIED, hasCapability } from "@/lib/mode";
import { OnshapeError } from "@/lib/onshape/client";
import { isUuid } from "@/lib/uuid";
import { bomUpdateCost, modelUpdateCost } from "@/lib/versions/updateCost";

// What an Update will spend, for the confirm window before it runs (Harel, 2026-12-19). A GET route,
// not a server action: the window opens while other actions may run. Free (no Onshape call) unless
// `exact=1`. ?flow=bom|cad|basepart &system=<id> or &robot=<id> (a robot's own Basepart).
export async function GET(request: Request) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await hasCapability("sync"))) return NextResponse.json({ error: DENIED.sync }, { status: 403 });
  const q = new URL(request.url).searchParams;
  const flow = q.get("flow");
  const systemId = q.get("system");
  const robotId = q.get("robot");
  const exact = q.get("exact") === "1";
  if (exact && !member.onshapeConnected) return NextResponse.json({ error: "Connect Onshape on your OrbitParts profile page first." }, { status: 403 });
  try {
    if (flow === "bom" && systemId && isUuid(systemId)) return NextResponse.json(await bomUpdateCost(systemId, member.id, exact));
    if (flow === "cad" && systemId && isUuid(systemId)) return NextResponse.json(await modelUpdateCost("final", { systemId }, member.id, exact));
    if (flow === "basepart" && systemId && isUuid(systemId)) return NextResponse.json(await modelUpdateCost("basepart", { systemId }, member.id, exact));
    if (flow === "basepart" && robotId && isUuid(robotId)) return NextResponse.json(await modelUpdateCost("basepart", { robotId }, member.id, exact));
    return NextResponse.json({ error: "Unknown update." }, { status: 400 });
  } catch (err) {
    if (err instanceof OnshapeError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
