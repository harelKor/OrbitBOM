import { and, count, eq, inArray, isNull } from "drizzle-orm";
import Link from "next/link";
import { db, schema } from "@/db";
import type { ModelKind } from "@/db/schema";
import { branchRobotLabel } from "@/config/robotKinds";
import { robotScope } from "@/lib/robotScope";
import { getMember } from "@/lib/auth";
import { TwinSetup } from "@/components/bom/TwinSetup";
import { FirstPictures } from "./FirstPictures";
import { Head } from "./Head";
import { HomeList } from "./HomeList";
import { MadeHere } from "./MadeHere";
import { UnsyncButton } from "./UnsyncButton";
import { UpdateBasepart, UpdateSystem } from "./UpdateTile";

const { reviewComments, robots, systems } = schema;

// The panel's first page on a linked tab (Harel, 2026-11-09): Onshape stays the place to look at the CAD on a PC, the app
// keeps the comments. Top to bottom (Harel, 2027-01-02): what goes to OrbitParts (Update), what there is to do here
// (HomeList), and the website's pages, which need more room and open in a new tab. A robot's main assembly has no update
// of its own. On a Basepart (Harel, 2026-11-12) there's no BOM: its update rebuilds the Basepart model, Geometry chooses
// its sketches, and comments and View CAD go on the Basepart model. Unsync at the bottom takes the link away.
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
  const cadHref = basepart ? `/robots/${robotId}/cad-review?${systemId ? `system=${systemId}&` : ""}model=basepart` : `${base}/cad-review`;
  // Robot B and Robot A share these Onshape documents as branches, so the head says which robot
  // (and system) this acts on, and every window the buttons open does (Harel, 2026-12-16).
  const robotLabel = branchRobotLabel(robot?.kind);
  const systemName = system?.name ?? null;
  const scope = robotScope(robot?.kind, systemName ?? "Whole robot");
  const site = "btn min-h-10 flex-1 justify-center active:scale-[0.98]";
  return (
    <>
      <Head title={systemName ?? "Whole robot"} robot={robotLabel} name={`${basepart ? "Basepart · " : ""}${robot?.name ?? "Robot"}`} />
      <div className="space-y-4 p-3">
        <MadeHere robotId={robotId} systemId={systemId} did={did} />
        {!basepart && systemId && <FirstPictures robotId={robotId} systemId={systemId} />}
        {!basepart && systemId && <TwinSetup systemId={systemId} />}
        {!basepart && systemId && <UpdateSystem systemId={systemId} robotId={robotId} scope={scope} />}
        {basepart && <UpdateBasepart robotId={robotId} systemId={systemId} scope={scope} />}
        <HomeList query={query} owner={owner} robotId={robotId} system={!!systemId} model={model} comments={open?.n ?? 0} />
        <div className="flex gap-2">
          {!basepart && (
            <a href={base} target="_blank" rel="noopener" className={site} title="On the website, in a new tab">
              BOM ↗
            </a>
          )}
          <a href={cadHref} target="_blank" rel="noopener" className={site} title="On the website, in a new tab">
            CAD page ↗
          </a>
          {basepart && (
            <Link href={`/onshape/panel/geometry?${query}&${owner}`} className={site} title="Choose the sketches the 3D views show">
              Geometry
            </Link>
          )}
        </div>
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
    </>
  );
}
