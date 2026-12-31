import Link from "next/link";
import { CelebrateAt100 } from "@/components/ui/CelebrateAt100";
import { isActive } from "@/lib/reviews/status";
import { notFound, redirect } from "next/navigation";
import { branchRobotLabel, hasSpares, isProject, isPrototypes } from "@/config/robotKinds";
import { robotScope } from "@/lib/robotScope";
import { Suspense } from "react";
import { RecentActions } from "@/components/actions/RecentActions";
import { AutoRefresh } from "@/components/bom/AutoRefresh";
import { REFRESH } from "@/config/refresh";
import { BomView } from "@/components/bom/BomView";
import { PhoneModelFold } from "@/components/bom/PhoneModelFold";
import { TwinSetup } from "@/components/bom/TwinSetup";
import { partPicture, partTitle } from "@/components/bom/types";
import { RobotViewer } from "@/components/dashboard/RobotViewer";
import { RetireButton, RetiredNote } from "@/components/prototypes/Retire";
import { TestCards } from "@/components/prototypes/TestCards";
import { StatusBar } from "@/components/StatusBar";
import { UpdateSystem } from "@/components/versions/UpdateSystem";
import { VersionsWindow } from "@/components/versions/VersionsWindow";
import { STATUSES } from "@/config/statuses";
import { requireProjectMember } from "@/lib/projectAccess";
import { listRecentActions } from "@/lib/data/actions";
import { listComments } from "@/lib/data/cadReview";
import { listPrototypeTests } from "@/lib/data/prototypeTests";
import { listInventoryNames } from "@/lib/data/inventory";
import { listDismissedParts, listSystemMerges, listSystemParts } from "@/lib/data/parts";
import { DismissedParts } from "@/components/bom/Collision";
import { getSystem } from "@/lib/data/robots";
import { listShellRobots } from "@/lib/data/shell";
import { fabStage } from "@/lib/fab";
import { robotModelBuiltAt } from "@/lib/model/build";
import { hasCapability } from "@/lib/mode";
import { unitsHeld, whatStops, type Stop } from "@/lib/prototypes/retirePlan";
import { isUuid } from "@/lib/uuid";
import { loadDraft } from "@/lib/versions/detect";
import { loadVersionTags } from "@/lib/versions/tags";

// The tab says which system of which robot (the side panel's list, read once per render).
export async function generateMetadata({ params }: { params: Promise<{ robotId: string; systemId: string }> }) {
  const { robotId, systemId } = await params;
  const robot = (await listShellRobots()).find((r) => r.id === robotId);
  const system = robot?.systems.find((s) => s.id === systemId);
  return { title: system ? `${system.name} · ${robot!.name} · OrbitParts` : "OrbitParts" };
}

// Update System checks Onshape in a server action; thumbnails follow from /api/systems/[id]/thumbnails.
export const maxDuration = 60;

export default async function SystemPage({
  params,
}: {
  params: Promise<{ robotId: string; systemId: string }>;
}) {
  const { robotId, systemId } = await params;
  if (!isUuid(robotId) || !isUuid(systemId)) notFound();
  // Everything in one parallel round: the page waits for the slowest query, not their sum.
  const member = await requireProjectMember(robotId);
  const [data, parts, merges, inventory, edit, modelBuiltAt, fabActions, systemActions, draft, versions, comments, dismissed] = await Promise.all([
    getSystem(robotId, systemId),
    listSystemParts(systemId),
    listSystemMerges(systemId),
    listInventoryNames(),
    hasCapability("sync"),
    robotModelBuiltAt(robotId),
    listRecentActions({ robotId, memberId: member.id, systemId, fabOnly: true }, 30),
    listRecentActions({ robotId, memberId: member.id, systemId }, 30),
    loadDraft(systemId),
    loadVersionTags(systemId),
    listComments(systemId),
    listDismissedParts(systemId),
  ]);
  if (!data) notFound();
  const { system, robot, breakdown } = data;
  // A Project has no systems: its parts and their tools are on its dashboard (Harel, 2026-12-13).
  if (isProject(robot.kind)) redirect(`/robots/${robot.id}`);
  const prototype = isPrototypes(robot.kind);
  const tests = prototype ? await listPrototypeTests(system.id) : [];
  // What Retire stops, and the bought parts to put back on the shelf (Harel, 2026-12-31).
  const stops: Record<Stop, number> = { make: 0, qa: 0, order: 0, way: 0 };
  if (prototype) for (const p of parts) { const s = whatStops(p); if (s) stops[s]++; }
  const held = prototype ? parts.flatMap((p) => { const n = unitsHeld(p); return n > 0 ? [{ id: p.id, name: partTitle(p), n, thumbUrl: partPicture(p) }] : []; }) : [];
  // A 3D view for a system with its Final; the Basepart is on the CAD page only (Harel, 2026-11-13).
  const has3d = !!system.assemblyUrl;
  // Open CAD Review comments: ticked off in the Commit window, counted on the chip.
  const openComments = comments.filter((c) => isActive(c.state));
  const waiting = comments.filter((c) => c.state === "to_check").length;
  const thumbs = Object.fromEntries(parts.map((p) => [p.id, p.thumbUrl]));
  const statusColor = new Map<string, string>(STATUSES.map((s) => [s.name, s.color]));
  // Robot B and Robot A share the CAD as Onshape branches: Update System and Versions say which
  // robot they act on (Harel, 2026-12-16).
  const scope = robotScope(robot.kind, system.name);
  const viewerParts = parts.flatMap((p) =>
    // A spare copy has its part's shape: the 3D view colours the part itself.
    p.modelKey && !p.spareOf
      ? [{ key: p.modelKey, color: statusColor.get(p.status) ?? "#cbd5e1", id: p.id, systemId: p.systemId, name: partTitle(p), fab: fabStage(p) !== null, ...(p.onshape && { onshape: p.onshape }) }]
      : [],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        {/* On a phone the name has the whole width and the progress goes under it: side by side the name
            was cut and its buttons lay over the status list. */}
        <div className="min-w-0 flex-1 max-sm:basis-full">
          <Link href={`/robots/${robot.id}`} className="text-sm text-subtle hover:text-fg">
            {robot.name}
          </Link>
          {/* Versions and Update system sit on the name's line. */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h1 translate="no" dir="auto" className="min-w-0 truncate display text-3xl text-accent">{system.name}</h1>
            {prototype && !system.retired && <RetireButton systemId={system.id} stops={stops} held={held} />}
            {system.assemblyUrl && (
              <div className="flex flex-wrap items-center gap-3">
                <Suspense>
                  <VersionsWindow systemId={system.id} tags={versions} thumbs={thumbs} scope={scope} />
                  <UpdateSystem systemId={system.id} draft={draft} lastSyncedAt={system.lastSyncedAt} thumbs={thumbs} latest={versions.latest && { id: versions.latest.id, label: versions.latest.label }} comments={openComments} robotLabel={branchRobotLabel(robot.kind)} scope={scope} />
                </Suspense>
                <ReviewChip href={`/robots/${robot.id}/systems/${system.id}/cad-review`} open={openComments.length} waiting={waiting} />
              </div>
            )}
          </div>
          {system.assemblyUrl && (
            <a href={system.assemblyUrl} target="_blank" rel="noreferrer" className="text-sm text-subtle hover:text-fg">
              Open in Onshape ↗
            </a>
          )}
        </div>
        <div className="w-full flex-1 max-sm:basis-full sm:max-w-md sm:min-w-60">
          <div className="mb-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums">{breakdown.percent}%</span>
            <CelebrateAt100 id={`system:${system.id}`} percent={breakdown.percent} />
            <span className="text-sm text-subtle tabular-nums">
              {breakdown.done}/{breakdown.total} parts done
            </span>
          </div>
          <StatusBar breakdown={breakdown} />
        </div>
      </div>

      {system.assemblyUrl && <TwinSetup systemId={system.id} />}

      {system.assemblyUrl && REFRESH.openPages && !system.retired && <AutoRefresh systemId={system.id} />}

      {system.retired && <RetiredNote systemId={system.id} at={system.retired.at} by={system.retired.by} held={held} />}

      {prototype && <TestCards systemId={system.id} tests={tests} />}

      {/* With a 3D view: on a big screen Recent actions is a column on its right that folds sideways,
          and the 3D view takes the rest (Harel, 2026-11-08). */}
      <div className={`grid gap-3 ${has3d ? "lg:h-[26rem] lg:grid-cols-[minmax(0,1fr)_auto]" : ""}`}>
        {(has3d || systemActions.length > 0) && (
          <div className="flex max-h-80 min-h-0 flex-col lg:order-last lg:max-h-none">
            <RecentActions actions={fabActions} systemActions={systemActions} max={30} variant="list" side={has3d} />
          </div>
        )}
        {/* A phone starts with the parts: a slim Show 3D strip there, the view only once pressed (Harel, 2026-12-30). */}
        {has3d && (
          <PhoneModelFold>
            <RobotViewer
              robotId={robot.id}
              systemId={system.id}
              statuses={breakdown.statuses.filter((s) => s.count > 0)}
              parts={viewerParts}
              builtAt={modelBuiltAt}
              hasAssembly={!!system.assemblyUrl}
              edit={edit}
            />
          </PhoneModelFold>
        )}
      </div>

      <BomView parts={parts} inventory={inventory} isAdmin={member.isAdmin} merges={merges} mergeSystemId={system.id} robotId={robot.id} allowRelease={!system.retired} versions={versions} stickyToolbar spares={hasSpares(robot.kind)} naming={{ systemId: system.id, year: robot.year, systemName: system.name, prototype }} />
      <DismissedParts parts={dismissed} />
      {parts.length === 0 && (
        <p className="rounded-lg border border-dashed border-line-strong p-8 text-center text-sm text-muted">
          {system.assemblyUrl
            ? edit
              ? "No parts yet. Click Update System to pull this system\u2019s parts from Onshape."
              : "No parts yet. The CAD Team clicks Update System to pull this system\u2019s parts from Onshape."
            : prototype
              ? "No parts yet. That\u2019s fine for a prototype: sync it from Onshape once there is CAD."
              : "No parts yet. An admin adds manual parts in Edit mode, or gives this system an Onshape assembly."}
        </p>
      )}
    </div>
  );
}

// The system's CAD Review: its open comments and those waiting for a mentor, one tap away.
function ReviewChip({ href, open, waiting }: { href: string; open: number; waiting: number }) {
  return (
    <Link
      href={href}
      className="press inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-sm font-semibold text-fg-2 hover:border-accent/50 hover:text-fg active:scale-[0.98] pointer-coarse:min-h-9"
    >
      CAD
      {open > 0 && <span className="rounded-full bg-amber-500/15 px-1.5 text-xs whitespace-nowrap text-warn tabular-nums">{open} open</span>}
      {waiting > 0 && <span className="rounded-full bg-sky-500/15 px-1.5 text-xs whitespace-nowrap text-info tabular-nums">{waiting} to approve</span>}
    </Link>
  );
}
