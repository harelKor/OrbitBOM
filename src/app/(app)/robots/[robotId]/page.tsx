import { areaOfMachine } from "@/config/machines";
import { ArrivalMark } from "@/components/shell/Arrivals";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { RecentActions } from "@/components/actions/RecentActions";
import { BomView } from "@/components/bom/BomView";
import { partTitle } from "@/components/bom/types";
import { AllParts } from "@/components/dashboard/AllParts";
import { CompletionRing } from "@/components/dashboard/CompletionRing";
import { RobotViewer } from "@/components/dashboard/RobotViewer";
import { SystemsLeft } from "@/components/dashboard/SystemsLeft";
import { QaBox } from "@/components/qa/QaBox";
import { PostProcessBox } from "@/components/fab/PostProcessBox";
import { StorageBox } from "@/components/storage/StorageBox";
import { Icon } from "@/components/ui/Icon";
import { requireProjectMember } from "@/lib/projectAccess";
import { listRecentActions } from "@/lib/data/actions";
import { listRobotGroups } from "@/lib/data/groups";
import { listInventoryNames, robotInventory } from "@/lib/data/inventory";
import { listRobotParts } from "@/lib/data/parts";
import { DONE_STATUSES, STATUSES } from "@/config/statuses";
import { robotModelBuiltAt } from "@/lib/model/build";
import { openIssueCounts } from "@/lib/data/issues";
import { getRobot } from "@/lib/data/robots";
import { listShellRobots } from "@/lib/data/shell";
import { AREA_READY, areaQueue, fabStage } from "@/lib/fab";
import { can } from "@/components/shell/mode";
import { getMode } from "@/lib/mode";
import { isUuid } from "@/lib/uuid";
import { processBreakdown } from "@/lib/stats";
import { storageTotal } from "@/lib/storage/usage";
import { assemblyPhase, hasSpares, isProject, isPrototypes, shownPhase } from "@/config/robotKinds";
import { inRobotOf, isInRobot } from "@/lib/assembly/inRobot";
import { ProjectBom } from "./ProjectBom";

// The tab says which robot; the side panel's list is read once per render, so this costs nothing more.
export async function generateMetadata({ params }: { params: Promise<{ robotId: string }> }) {
  const { robotId } = await params;
  const robot = (await listShellRobots()).find((r) => r.id === robotId);
  return { title: `${robot?.name ?? "Robot Dashboard"} · OrbitParts` };
}

// The robot dashboard: launch cards for Shop Fab, Factory Fab and 3D Printing, status and process
// completion, Ready for QA and Post Process, the 3D stage, a compact Inventory box above Recent
// actions, and every part of the robot (searched and filtered from the top bar). One layout for
// every team; a box glows when it holds work for the member's team (Harel, 2026-11-07).
// The robot's phase changes it (Harel, 2026-12-13): in CAD the manufacturing boxes are dimmed; in
// Assembly and Playing an Assembly box takes Factory Fab's and 3D Printing's place. A Project's
// parts are straight on it, with its system's tools (ProjectBom).
export default async function RobotPage({ params }: { params: Promise<{ robotId: string }> }) {
  const { robotId } = await params;
  if (!isUuid(robotId)) notFound();
  // Everything in one parallel round: the page waits for the slowest query, not their sum.
  // The effective mode, so an admin previewing Build or CAD sees that team's glows.
  const [member, mode] = await Promise.all([requireProjectMember(robotId), getMode()]);
  const build = mode === "build";
  const cad = mode === "cad";
  // Update 3D model is an Onshape sync: CAD Team and Edit.
  const edit = can(mode, "sync");
  const [data, allParts, inventoryNames, inventory, modelBuiltAt, actions, stored, groups, issueCounts] = await Promise.all([
    getRobot(robotId),
    listRobotParts(robotId),
    listInventoryNames(),
    robotInventory(robotId),
    robotModelBuiltAt(robotId),
    listRecentActions({ robotId, memberId: member.id }),
    storageTotal(),
    listRobotGroups(robotId),
    openIssueCounts(),
  ]);
  if (!data) notFound();
  const { robot, breakdown } = data;
  // Retired prototypes are only in the side panel (Harel, 2026-12-31). What still comes for one (an order
  // on its way when it was retired) waits for its QA here like any other.
  const retired = new Set(data.systems.filter((s) => s.retired).map((s) => s.id));
  const parts = retired.size ? allParts.filter((p) => !retired.has(p.systemId) || p.status === "Ready for QA") : allParts;
  const systems = data.systems.filter((s) => !s.retired);
  const phase = shownPhase(robot);
  const dim = phase === "cad";
  const assembling = assemblyPhase(phase);
  const openIssues = phase === "playing" ? (issueCounts.get(robotId) ?? 0) : 0;
  const projectSystem = isProject(robot.kind) ? data.systems[0] : undefined;
  // The Assembly box: the parts sent to assembly (spare copies aren't the robot's), and how many are
  // all in the robot.
  const sent = parts.filter((p) => p.assemblySentAt && !p.spareOf);
  const assembly = { count: sent.filter((p) => !isInRobot(p)).length, inRobot: sent.filter((p) => isInRobot(p)).length, copies: sent.reduce((n, p) => n + inRobotOf(p), 0) };
  const counted = inventory.filter((i) => !i.sheet);
  const shortItems = counted.filter((i) => i.covered < i.needed).length;
  const neededUnits = counted.reduce((n, i) => n + i.needed, 0);
  const coveredUnits = counted.reduce((n, i) => n + i.covered, 0);

  const inProcess = parts.filter((p) => fabStage(p) === "inProcess").length;
  const ready = parts.filter((p) => fabStage(p) === "ready").length;
  const processes = processBreakdown(parts);
  const qaCount = new Map<string, number>();
  for (const p of parts) if (p.status === "Ready for QA") qaCount.set(p.systemId, (qaCount.get(p.systemId) ?? 0) + 1);
  const qaSystems = data.systems.flatMap((s) => (qaCount.has(s.id) ? [{ id: s.id, name: s.name, count: qaCount.get(s.id)! }] : []));
  const qaTotal = qaSystems.reduce((n, s) => n + s.count, 0);
  const postParts = parts.filter((p) => p.status === "Post Processing");
  // Factory Fab's and 3D Printing's queues, counted the way their pages and the side panel count them.
  const area = (a: "factory" | "print") => {
    const queued = parts.filter((p) => areaQueue(p, a));
    return { count: queued.length, released: queued.filter((p) => AREA_READY[a].includes(p.status)).length };
  };
  const factory = area("factory");
  const print = area("print");
  // The member's Shop Fab batches with a part not made yet (below Ready for QA): Shop Fab glows
  // and says "You have X" (Harel, 2026-11-07).
  const myBatches = groups.filter((g) => {
    if (g.madeBy !== member.name || areaOfMachine(g.machine)) return false;
    const members = parts.filter((p) => p.groups.some((x) => x.id === g.id));
    return members.some((p) => !(DONE_STATUSES as string[]).includes(p.status));
  }).length;
  const activeStatuses = breakdown.statuses.filter((s) => s.count > 0);
  // BOM parts by their key in the 3D model, with their status colour.
  const statusColor = new Map<string, string>(STATUSES.map((s) => [s.name, s.color]));
  const viewerParts = parts.flatMap((p) =>
    // A spare copy has its part's shape: the 3D view colours the part itself.
    p.modelKey && !p.spareOf
      ? [{ key: p.modelKey, color: statusColor.get(p.status) ?? "#cbd5e1", id: p.id, systemId: p.systemId, name: partTitle(p), fab: fabStage(p) !== null, ...(p.onshape && { onshape: p.onshape }) }]
      : [],
  );

  // The status breakdown: on a phone a folded section under Inventory, closed at first (Harel,
  // 2026-11-07). From md up there's no Status box: the 3D view's Status shows the robot's and each
  // machine's progress over the model (Harel, 2026-12-19).
  const statusBody = (
    <>
      {/* A narrow box puts the ring above the list, so the status names aren't cut. */}
      <div className="flex flex-col items-center gap-5 @min-[22rem]:flex-row">
        <CompletionRing percent={breakdown.percent} done={breakdown.done} total={breakdown.total} />
        <ul className="w-full min-w-0 flex-1 space-y-1.5 text-sm">
          {activeStatuses.map((s) => (
            <li key={s.name} className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
              <span translate="no" dir="auto" className="min-w-0 flex-1 truncate text-fg-2">{s.name}</span>
              <span className="font-semibold tabular-nums">{s.count}</span>
              <span className="w-10 text-right text-xs text-subtle tabular-nums">{s.percent}%</span>
            </li>
          ))}
          {activeStatuses.length === 0 && <li className="text-subtle">No parts yet. Pick a system on the right and update its BOM.</li>}
        </ul>
      </div>
      {processes.length > 0 && (
        <div>
          <h2 className="mb-2 text-xs font-semibold text-muted">By process</h2>
          <ul className="space-y-2">
            {processes.map((p) => (
              <li key={p.id}>
                <Link href={processHref(robot.id, p.id)} className="group block">
                  <div className="mb-1 flex items-baseline justify-between text-xs">
                    <span className="text-fg-2 group-hover:text-fg">{p.name}</span>
                    <span className="text-subtle tabular-nums">
                      {p.done}/{p.total}, {p.percent}%
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-raised">
                    <div className="h-full rounded-full bg-gradient-to-r from-accent to-gold" style={{ width: `${p.percent}%` }} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );

  // Sized by the room the page has (container queries on this div), not the screen: the side
  // panels open or closed change it a lot on the same PC (Harel, 2026-11-07).
  // The CAD Team's rows, one per system: on top while the robot is designed, else under the 3D view
  // (Harel, 2026-12-31). A Project has no systems; prototypes have no phases and are always being designed.
  const setsUp = dim || isPrototypes(robot.kind);
  const systemRows = can(mode, "draw") && !projectSystem && (
    <SystemsLeft robotId={robot.id} systems={systems} parts={parts} cad={setsUp} prototype={isPrototypes(robot.kind)} own={member.systemId} today={new Date().toISOString().slice(0, 10)} />
  );
  return (
    <div className="@container/dash space-y-5">
      {/* No name and year on top: the robot is picked in the side panel (Harel, 2026-11-07). */}
      <h1 translate="no" className="sr-only">{robot.name}</h1>
      {setsUp && systemRows}

      {/* With room for it, the launch boxes and the row below fill the screen so the Inventory box's
          bottom sits a little above the screen's bottom, whatever the screen's height (8rem: main's
          top padding, the gap, the Inventory box and that offset; never under 36rem, so a short
          screen scrolls instead of crushing them) (Harel, 2026-11-07). */}
      <div className="space-y-5 @5xl:flex @5xl:h-[max(36rem,calc(100dvh-var(--topbar-h,2.75rem)-8rem))] @5xl:flex-col @5xl:gap-3 @5xl:space-y-0">
      <div className="grid gap-3 @5xl:grid-cols-2">
        {/* Glows while Shop Fab has parts this member hasn't seen (src/lib/seen.ts), or batches of theirs to make. */}
        <ArrivalMark page={`fab:${robot.id}`}>
          <LaunchCard
            href={myBatches ? `/robots/${robot.id}/fab?mine=1` : `/robots/${robot.id}/fab`}
            icon="fab"
            title="Shop Fab"
            count={inProcess + ready}
            detail={`${inProcess} in process, ${ready} released`}
            tag={myBatches ? `You have ${myBatches}` : undefined}
            glow={!dim && myBatches > 0}
            dim={dim}
          />
        </ArrivalMark>
        {assembling ? (
          <LaunchCard
            href={`/robots/${robot.id}/assembly`}
            icon="wrench"
            title="Assembly"
            count={assembly.count}
            detail={`${assembly.inRobot} in the robot, ${assembly.copies} ${assembly.copies === 1 ? "copy" : "copies"} built in`}
            glow={build && assembly.count > 0}
          />
        ) : (
          /* 3D Printing next to Shop Fab takes two thirds, Factory Fab on the right a third (Harel, 2026-11-07).
             On a phone a third was too narrow for "Factory Fab" and "1 released": halves there. */
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <ArrivalMark prefix={`print:${robot.id}:`}>
              <AreaCard href={`/robots/${robot.id}/printing`} icon="printer" title="3D Printing" count={print.count} released={print.released} glow={!dim && cad && print.count > 0} dim={dim} />
            </ArrivalMark>
            <ArrivalMark prefix={`factory:${robot.id}:`}>
              <AreaCard href={`/robots/${robot.id}/factory`} icon="factory" title="Factory Fab" count={factory.count} released={factory.released} dim={dim} />
            </ArrivalMark>
          </div>
        )}
      </div>

      {/* What broke and isn't closed yet, while the robot plays (Harel, 2026-12-24). */}
      {openIssues > 0 && (
        <Link href={`/robots/${robot.id}/issues`} className="card-interactive group flex items-center gap-3 border-rose-400/60 px-4 py-3 active:scale-[0.98]">
          <Icon name="alert" className="h-5 w-5 shrink-0 text-bad" />
          <span className="flex-1 font-medium text-fg-2">{openIssues === 1 ? "1 open issue" : `${openIssues} open issues`}</span>
          <Icon name="arrow" className="h-5 w-5 shrink-0 text-subtle transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-fg" />
        </Link>
      )}

      {/* On a PC the 3D view is the widest column and keeps its shape, so it sets the row's height (Harel, 2026-11-07). */}
      {/* The QA column sizes itself (by the page's width); the 3D view takes the rest. */}
      {/* Side by side from a narrower page than the launch boxes, so with both side columns open the
          3D view is still the main thing, as with them closed (Harel, 2026-11-12). */}
      <div className="grid gap-3 @3xl:flex @5xl:min-h-0 @5xl:flex-1">
        <div className={`grid grid-cols-2 gap-3 @3xl:w-[max(8rem,13.3cqw)] @3xl:shrink-0 @3xl:grid-cols-1 @3xl:grid-rows-2 @5xl:min-h-0 ${dim ? DIM : ""}`}>
          <QaBox robotId={robot.id} systems={qaSystems} parts={parts.filter((p) => p.status === "Ready for QA")} inventory={inventoryNames} isAdmin={member.isAdmin} glow={!dim && cad && qaTotal > 0} />
          <PostProcessBox robotId={robot.id} parts={postParts} inventory={inventoryNames} isAdmin={member.isAdmin} glow={!dim && build && postParts.length > 0} />
        </div>
        <div className="flex min-w-0 flex-col @3xl:flex-1 @5xl:min-h-0">
          <RobotViewer
            robotId={robot.id}
            statuses={activeStatuses}
            parts={viewerParts}
            builtAt={modelBuiltAt}
            hasAssembly={!!robot.mainAssemblyUrl || data.systems.some((s) => s.assemblyUrl)}
            edit={edit}
            progress={{ percent: breakdown.percent, done: breakdown.done, total: breakdown.total, machines: processes.map((p) => ({ ...p, href: processHref(robot.id, p.id) })) }}
          />
        </div>
      </div>
      </div>

      {!setsUp && systemRows}

      <Suspense>
        <StorageBox total={stored} />
      </Suspense>

      <Link href={`/robots/${robot.id}/inventory`} className="card-interactive group flex items-center gap-3 px-4 py-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-raised text-accent-hover group-hover:border-accent/60">
          <Icon name="box" className="h-5 w-5" />
        </span>
        <span className="font-medium text-fg-2">Inventory</span>
        <span className="font-mono font-semibold text-accent tabular-nums">{shortItems}</span>
        <span className="text-sm text-muted">{shortItems === 1 ? "item short" : "items short"}</span>
        <span className="min-w-0 flex-1 truncate text-right text-sm text-subtle">
          {inventory.length ? `${coveredUnits}/${neededUnits} units covered by the shelf` : "No parts linked to inventory yet"}
        </span>
        <Icon name="arrow" className="h-5 w-5 shrink-0 text-subtle transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-fg" />
      </Link>

      <details className="@container group/status panel md:hidden">
        <summary className="press flex cursor-pointer list-none items-center gap-3 px-4 py-3 select-none [&::-webkit-details-marker]:hidden">
          <Icon name="chevron" className="h-5 w-5 shrink-0 text-subtle transition-transform group-open/status:rotate-90" />
          <span className="flex-1 font-medium text-fg-2">Status</span>
          <span className="text-sm text-subtle tabular-nums">
            {breakdown.percent}%, {breakdown.done}/{breakdown.total} done
          </span>
        </summary>
        <div className="space-y-5 px-4 pb-4">{statusBody}</div>
      </details>

      <RecentActions actions={actions} max={8} />

      {projectSystem ? (
        <ProjectBom robotId={robot.id} system={projectSystem} parts={parts} inventory={inventoryNames} isAdmin={member.isAdmin} spares={hasSpares(robot.kind)} />
      ) : (
        <AllParts robotId={robot.id} count={parts.length}>
          <BomView parts={parts} inventory={inventoryNames} isAdmin={member.isAdmin} showSystem allowBulkEdit={false} robotId={robot.id} groupBySystem spares={hasSpares(robot.kind)} />
        </AllParts>
      )}

    </div>
  );
}

// The manufacturing boxes in the CAD phase: still there and clickable, but quiet (Harel, 2026-12-13).
const DIM = "opacity-45 saturate-50 transition-opacity hover:opacity-80";

function LaunchCard({ href, icon, title, count, detail, tag, glow, dim }: { href: string; icon: "fab" | "wrench"; title: string; count: number; detail: string; tag?: string; glow?: boolean; dim?: boolean }) {
  return (
    <Link href={href} data-arrival={glow ? "" : undefined} className={`@container card-interactive group flex items-center gap-6 p-6 active:scale-[0.98] sm:p-8 ${dim ? DIM : ""}`}>
      <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-raised text-accent-hover group-hover:border-accent/60 sm:h-20 sm:w-20">
        <Icon name={icon} className="h-9 w-9" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-lg font-medium text-muted">{title}</span>
          {tag && <span className="rounded-full border border-amber-400/60 bg-amber-400/15 px-2.5 py-0.5 text-xs font-semibold text-warn tabular-nums @min-[34rem]:hidden">{tag}</span>}
        </div>
        <div className="display text-6xl text-accent tabular-nums">
          {count} <span className="text-2xl font-medium text-muted">{count === 1 ? "part" : "parts"}</span>
        </div>
        <div className="text-sm text-subtle sm:truncate">{detail}</div>
      </div>
      {/* A wide card's tag fills its empty right side, bigger the more room there is (Harel, 2026-11-07). */}
      {tag && (
        <span className="hidden shrink-0 rounded-2xl border-2 border-amber-400/70 bg-amber-400/15 px-4 py-2 text-xl font-bold whitespace-nowrap text-warn tabular-nums @min-[34rem]:block @min-[44rem]:px-6 @min-[44rem]:py-3 @min-[44rem]:text-2xl">
          {tag}
        </span>
      )}
      <Icon name="arrow" className="h-8 w-8 shrink-0 text-subtle transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-fg" />
    </Link>
  );
}

// Factory Fab's and 3D Printing's launch boxes: the parts waiting in that area, and how many of
// them are released (not started yet). The icon, "parts" and the arrow show only when the box has
// room for them, so a narrow box keeps its name whole.
function AreaCard({ href, icon, title, count, released, glow, dim }: { href: string; icon: "factory" | "printer"; title: string; count: number; released: number; glow?: boolean; dim?: boolean }) {
  return (
    <Link href={href} data-arrival={glow ? "" : undefined} className={`@container card-interactive group flex min-w-0 items-center gap-5 p-4 active:scale-[0.98] @min-[16rem]:p-6 ${dim ? DIM : ""}`}>
      <span className="hidden h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-raised text-accent-hover group-hover:border-accent/60 @min-[18rem]:flex">
        <Icon name={icon} className="h-8 w-8" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-base leading-tight font-medium text-muted @min-[14rem]:truncate @min-[14rem]:text-lg">{title}</div>
        <div className="display text-5xl text-accent tabular-nums @min-[14rem]:text-6xl">
          {count}
          <span className="hidden text-xl font-medium text-muted @min-[14rem]:inline @min-[20rem]:text-2xl"> {count === 1 ? "part" : "parts"}</span>
        </div>
        <div className="text-sm leading-tight text-subtle tabular-nums @min-[14rem]:truncate">{released} released</div>
      </div>
      <Icon name="arrow" className="hidden h-7 w-7 shrink-0 text-subtle transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-fg @min-[24rem]:block" />
    </Link>
  );
}

// A process's own page: a printer's on 3D Printing, a factory's on Factory Fab, else Shop Fab's tab.
function processHref(robotId: string, machine: string) {
  const area = areaOfMachine(machine);
  return area === "print" ? `/robots/${robotId}/printing/${machine}` : area === "factory" ? `/robots/${robotId}/factory/${machine}` : `/robots/${robotId}/fab?machine=${machine}`;
}
