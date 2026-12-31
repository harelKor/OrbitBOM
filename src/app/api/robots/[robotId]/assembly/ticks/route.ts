import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { ticksWord } from "@/lib/assembly/doing";
import { liveAll, robotLayout, stepTicks } from "@/lib/assembly/liveRead";
import { whoIsOn } from "@/lib/assembly/workingSave";
import { stockWord } from "@/lib/data/assembly";
import { myAccess } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

// One short word that changes when a step was ticked, taken back or edited, or someone started
// or stopped building one: an open Assembly page asks for it (components/assembly/useOthersTicks.ts).
// `?have=<its own word>`: when the word moved, the answer also holds the steps and the rows that move with a
// tick (lib/assembly/live.ts), so the page puts them in itself; it reads the page again only when a step
// itself changed.
// `layout` and `stock`, two more words: the steps' order with the sub-assemblies, and the parts' stock and
// amounts. The page is read again when they moved (`behind` in lib/assembly/live.ts).
export async function GET(request: Request, { params }: { params: Promise<{ robotId: string }> }) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { robotId } = await params;
  const mine = await myAccess(); // null: every project is open
  if (!isUuid(robotId) || (mine && !mine.open.has(robotId))) return NextResponse.json({ error: "Unknown robot." }, { status: 404 });
  const have = new URL(request.url).searchParams.get("have");
  const [on, rows, layout, stock] = await Promise.all([whoIsOn(robotId), stepTicks(robotId), robotLayout(robotId), stockWord(robotId)]);
  const word = ticksWord(
    rows.map((r) => ({ at: r.tick?.at ?? null, updatedAt: r.updatedAt })),
    [...on].map(([step, w]) => ({ step, member: w.id })),
  );
  if (have === null || have === word) return NextResponse.json({ word, layout, stock });
  return NextResponse.json({ word, layout, stock, steps: rows.map((r) => ({ id: r.id, updatedAt: r.updatedAt })), live: await liveAll(robotId, rows, Object.fromEntries(on)) });
}
