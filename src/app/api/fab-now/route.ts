import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { listRobotParts, listSystemParts } from "@/lib/data/parts";
import { fabPlace, type FabPlace } from "@/lib/fab";
import { isUuid } from "@/lib/uuid";
import { piecesMade } from "@/lib/versions/oldPieces";

export type FabNow = { id: string; key: string | null; place: FabPlace; status: string };
// Parts nobody is making any more, with the pieces made: asked about when their shape changes.
export type FabMade = { id: string; made: number };

// The parts of a system (?system=) or robot (?robot=) that are in fab right now, for the Commit
// windows' warning (Harel, 2026-12-22). The part lists come from the server's memory (cachedRows).
export async function GET(request: Request) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const url = new URL(request.url);
  const system = url.searchParams.get("system");
  const id = system ?? url.searchParams.get("robot");
  if (!id || !isUuid(id)) return NextResponse.json({ error: "Unknown system." }, { status: 400 });
  const list = await (system ? listSystemParts(id) : listRobotParts(id));
  const parts = list.flatMap((p): FabNow[] => {
    const place = fabPlace(p);
    return place ? [{ id: p.id, key: p.modelKey, place, status: p.status }] : [];
  });
  const made = list.flatMap((p): FabMade[] => {
    const n = p.fabLock && fabPlace(p) === null ? piecesMade(p) : 0;
    return n ? [{ id: p.id, made: n }] : [];
  });
  return NextResponse.json({ parts, made });
}
