import { and, count, eq, inArray, isNull } from "drizzle-orm";
import Link from "next/link";
import { db, schema } from "@/db";
import type { ModelKind } from "@/db/schema";
import { branchRobotLabel } from "@/config/robotKinds";
import { robotScope } from "@/lib/robotScope";
import { getMember } from "@/lib/auth";
import { TwinSetup } from "@/components/bom/TwinSetup";
import { BasepartTile } from "./BasepartTile";
import { FirstPictures } from "./FirstPictures";
import { MadeHere } from "./MadeHere";
import { Tile } from "./tiles";
import { UnsyncButton } from "./UnsyncButton";
import { UpdateTile } from "./UpdateTile";

const { reviewComments, robots, systems } = schema;

// The panel's first page on a linked assembly (Harel, 2026-11-09): Onshape stays the place to look
// at the CAD on a PC, the app keeps the comments. Update system and Comment stay in the panel;
// the BOM and the CAD page need more room, so they open in a new tab. A robot's main assembly
// has no Update system. On a Basepart (Harel, 2026-11-12) there's no BOM to update: Update 3D view
// rebuilds the Basepart model, Geometry chooses its sketches, and comments and View CAD go on the
// Basepart model. Unsync at the bottom takes the link away.
// `did`: the open Onshape document, for the note on its parts being made (MadeHere).
export async function PanelHome({ robotId, systemId, query, model, did }: { robotId: string; systemId: string | null; query: string; model: ModelKind; did: string }) {
  const [[robot], [system], [open], member] = await Promise.all([
    db.select({ name: robots.name, kind: robots.kind }).from(robots).where(eq(robots.id, robotId)),
    systemId ? db.select({ name: systems.name, finalKind: systems.finalKind }).from(systems).where(eq(systems.id, systemId)) : Promise.resolve([]),
    db
      .select({ n: count() })
      .from(reviewComments)
      .where(and(systemId ? eq(reviewComments.systemId, systemId) : and(eq(reviewComments.robotId, robotId), isNull(reviewComments.systemId)), inArray(reviewComments.state, ["open", "on_it"]))),
    getMember(),
  ]);
  const basepart = model === "basepart";
  const base = systemId ? `/robots/${robotId}/systems/${systemId}` : `/robots/${robotId}`;
  const owner = systemId ? `systemId=${systemId}` : `robotId=${robotId}`;
  const commentHref = `/onshape/panel/comments?${query}&${owner}${basepart ? "&model=basepart" : ""}`;
  const cadHref = basepart ? `/robots/${robotId}/cad-review?${systemId ? `system=${systemId}&` : ""}model=basepart` : `${base}/cad-review`;
  const n = open?.n ?? 0;
  // Four big tiles at most: on a system Insert is a fifth, so it's a short wide one under them (Harel, 2026-12-26).
  const fifth = !basepart && !!systemId;
  // Robot B and Robot A share these Onshape documents as branches, so the panel says which robot
  // (and system) it acts on, and every button below carries it (Harel, 2026-12-16).
  const robotLabel = branchRobotLabel(robot?.kind);
  const systemName = system?.name ?? null;
  const scope = robotScope(robot?.kind, systemName ?? "Whole robot");
  const insert = <Tile href={`/onshape/panel/insert?${query}&robotId=${robotId}`} icon="⤓" title="Insert" sub="Parts from a robot or the shelf, at a version" tone="sky" short={fifth} />;
  // Big tiles that fill the panel's height (Harel, 2026-11-10): the panel is tall and narrow,
  // so they stack, and side by side once it's dragged wider.
  return (
    <div className="flex min-h-[calc(100dvh-3.5rem)] flex-col gap-3">
      <div>
        <p className="text-xs text-muted">
          {robot?.name ?? "Robot"}
          {basepart ? " · Basepart" : ""}
        </p>
        <div className="flex items-center gap-2">
          <h1 className="min-w-0 flex-1 text-xl font-bold break-words text-fg">
            {robotLabel && <span className="mr-1.5 inline-block rounded-md bg-accent px-2 py-0.5 align-[0.1em] text-base text-white">{robotLabel}</span>}
            {systemName ?? "Whole robot"}
          </h1>
          {/* Used rarely, so a small button here and four big tiles below (Harel, 2026-12-24). */}
          {basepart && (
            <Link href={`/onshape/panel/geometry?${query}&${owner}`} className="btn h-9 shrink-0 gap-1.5 px-3 text-sm active:scale-[0.98]" title="Choose the sketches the 3D views show">
              <span aria-hidden>✎</span>
              Geometry
            </Link>
          )}
        </div>
      </div>
      <MadeHere robotId={robotId} systemId={systemId} did={did} />
      {!basepart && systemId && <FirstPictures robotId={robotId} systemId={systemId} />}
      {!basepart && systemId && <TwinSetup systemId={systemId} />}
      <div className="grid flex-1 auto-rows-fr grid-cols-1 gap-3 min-[520px]:grid-cols-2">
        {!basepart && systemId && <UpdateTile systemId={systemId} robotId={robotId} robotLabel={robotLabel} scope={scope} />}
        {basepart && <BasepartTile robotId={robotId} robotLabel={robotLabel} scope={scope} systemId={systemId} />}
        <Tile href={commentHref} icon="💬" title="Comment" sub={n ? `${n} open comment${n === 1 ? "" : "s"}` : scope ? `On ${scope}: write a comment, snip the model` : "Write a comment, snip the model"} tone="amber" badge={n || null} />
        {!basepart && <Tile href={base} icon="☰" title="View BOM" sub="Opens in a new tab" tone="sky" external />}
        <Tile href={cadHref} icon="◈" title="View CAD" sub="Opens in a new tab" tone="violet" external />
        {!fifth && insert}
      </div>
      {fifth && insert}
      {/* Unsync (Harel, 2026-12-20): a robot's own link is an admin's, as syncing it is. */}
      {(systemId || member?.isAdmin) && (
        <UnsyncButton
          target={systemId ? { systemId } : { robotId }}
          model={model}
          query={query}
          what={basepart ? "Basepart" : system?.finalKind === "partstudio" ? "Part Studio" : "Final assembly"}
          owner={`${robotLabel ? `${robotLabel}'s ` : ""}${systemName ?? robot?.name ?? "the robot"}`}
        />
      )}
    </div>
  );
}
