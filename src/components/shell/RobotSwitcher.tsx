"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { FastLink } from "@/components/ui/FastLink";
import { Icon } from "@/components/ui/Icon";
import { Dialog } from "@/components/Dialog";
import { isProject, isPrototypes, robotKindLabel } from "@/config/robotKinds";
import { NewSystemButton } from "@/app/(app)/robots/[robotId]/NewSystemButton";
import { RobotSettings } from "@/app/(app)/robots/[robotId]/RobotSettings";
import { SystemSettings } from "@/app/(app)/robots/[robotId]/systems/[systemId]/SystemSettings";
import type { ShellRobot, ShellSystem } from "@/lib/data/shell";
import { EditOnly } from "./ModeContext";
import { CloseColumn } from "./LeftNav";
import { RequestAccess } from "./RequestAccess";
import { selectRobot, useRobotContext } from "./useRobotContext";

// Robots, and the active robot's systems, one click away on every page. In Edit mode each
// robot card and system tile has its settings gear in the corner. Clicking another robot on one of a
// robot's pages (dashboard, To Fab, Factory Fab, To Review, inventory) opens the same page for it at
// once (Harel, 2026-11-04); elsewhere (a system, a page without a robot) it selects the robot (side
// links and its systems follow it, the page stays). Clicking the selected one opens its dashboard.
// For the Build Team, once a project is marked as theirs, it's the selected one and the others are
// dimmed: pressing one opens the window that asks an admin for it (Harel, 2026-12-23).
const ROBOT_PAGE = /^\/robots\/[0-9a-f-]{36}((?:\/(?:fab|review|cad-review|assembly|inventory|main|(?:factory|printing)(?:\/[\w-]+)?))?)\/?$/;
export function RobotSwitcher({ robots, lastRobotId, isAdmin, onClose }: { robots: ShellRobot[]; lastRobotId: string | null; isAdmin: boolean; onClose?: () => void }) {
  const { pathname, robot: current, systemId } = useRobotContext(robots, lastRobotId);
  const query = useSearchParams().toString();
  const page = pathname.match(ROBOT_PAGE);
  // The same page for another robot, or null where the page stays and only the pick changes.
  const samePage = (id: string) => (page ? `/robots/${id}${page[1]}${query ? `?${query}` : ""}` : null);
  const router = useRouter();
  const [asking, setAsking] = useState<string | null>(null);
  // Closes by itself once an admin has opened the project.
  const asked = robots.find((r) => r.id === asking && r.locked);
  const loose = robots.filter((r) => r.folder !== "old");
  const old = robots.filter((r) => r.folder === "old");
  const expanded = current;
  const inUse = expanded?.systems.filter((s) => !s.retired) ?? [];
  const retired = expanded?.systems.filter((s) => s.retired) ?? [];
  const tiles = (r: ShellRobot, list: ShellSystem[]) => (
    <div className="grid grid-cols-2 gap-2">
      {list.map((s) => (
        <SystemTile key={s.id} robotId={r.id} system={s} mains={isPrototypes(r.kind) ? r.mains : undefined} active={s.id === systemId} isAdmin={isAdmin} pathname={pathname} />
      ))}
    </div>
  );
  const card = (r: ShellRobot) => (
    <RobotCard
      key={r.id}
      robot={r}
      current={r.id === current?.id}
      overview={r.id === current?.id && !systemId && !pathname.includes("/fab") && !pathname.includes("/factory") && !pathname.includes("/printing") && !pathname.includes("/review")}
      isAdmin={isAdmin}
      samePage={samePage(r.id)}
      onSelect={() => selectRobot(r.id)}
      onAsk={() => {
        setAsking(r.id);
        // An answer that came since this page was drawn.
        if (r.requested) router.refresh();
      }}
    />
  );

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div data-wco-bar="" data-wco-robots="" className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 bg-bar px-4 text-white">
        <span className="text-sm font-semibold">Projects</span>
        <span className="flex items-center gap-1">
          <EditOnly>
            <Link href="/robots/new" className="press rounded-md border border-white/40 px-2 py-1 text-xs font-semibold hover:bg-white/10">
              + New project
            </Link>
          </EditOnly>
          {onClose && <CloseColumn label="Hide the projects" onClick={onClose} />}
        </span>
      </div>
      <div className="space-y-2 p-2">
        {robots.length === 0 && <p className="px-2 py-4 text-sm text-subtle">No projects yet.</p>}
        {loose.map((r) => card(r))}
      </div>
      {/* A Project has no systems (Harel, 2026-12-13). */}
      {expanded && !isProject(expanded.kind) && (
        <div className="border-t border-line p-2">
          <div className="flex items-center justify-between gap-2 px-1 pt-1 pb-2">
            <span className="truncate text-xs font-semibold text-muted">
              <span translate="no">{expanded.name}</span> {isPrototypes(expanded.kind) ? "prototypes" : "systems"}
            </span>
            <EditOnly>
              <NewSystemButton robotId={expanded.id} small prototype={isPrototypes(expanded.kind)} />
            </EditOnly>
          </div>
          {tiles(expanded, inUse)}
          {inUse.length === 0 && <p className="px-2 text-xs text-subtle">{isPrototypes(expanded.kind) ? "No prototypes yet." : "No systems yet."}</p>}
          {/* Prototypes put away (Harel, 2026-12-31); closed until pressed, open on one of them. */}
          {retired.length > 0 && (
            <details key={expanded.id} open={retired.some((s) => s.id === systemId)} className="group/retired mt-2">
              <summary className="press flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-muted hover:text-fg active:scale-[0.98] [&::-webkit-details-marker]:hidden">
                <Icon name="chevron" className="h-3.5 w-3.5 shrink-0 transition-transform group-open/retired:rotate-90" />
                <span className="min-w-0 flex-1 truncate">Retired</span>
                <span className="font-normal tabular-nums text-subtle">{retired.length}</span>
              </summary>
              <div className="mt-2">{tiles(expanded, retired)}</div>
            </details>
          )}
        </div>
      )}

      {old.length > 0 && (
        <OldSection count={old.length} holdsCurrent={old.some((r) => r.id === current?.id)}>
          {old.map((r) => card(r))}
        </OldSection>
      )}
      <Dialog open={!!asked} onClose={() => setAsking(null)} title={<span translate="no">{asked?.name}</span>} compact>
        {asked && <RequestAccess robot={asked} isAdmin={isAdmin} />}
      </Dialog>
    </div>
  );
}

// The Old folder folds open and closed; each browser remembers which (Harel, 2026-11-24). Until it
// has read that, it's open while it holds the selected project.
const FOLDERS_KEY = "orbit-robot-folders";
function OldSection({ count, holdsCurrent, children }: { count: number; holdsCurrent: boolean; children: React.ReactNode }) {
  const [saved, setSaved] = useState<boolean | null>(null);
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(FOLDERS_KEY) ?? "{}").old;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only memory
      if (typeof v === "boolean") setSaved(v);
    } catch {}
  }, []);
  const open = saved ?? holdsCurrent;
  const toggle = () => {
    setSaved(!open);
    try {
      localStorage.setItem(FOLDERS_KEY, JSON.stringify({ old: !open }));
    } catch {}
  };
  return (
    <div className="border-t border-line p-2">
      <button type="button" onClick={toggle} aria-expanded={open} className="press flex min-h-9 w-full items-center gap-1.5 rounded-md px-2 text-left text-xs font-semibold text-muted hover:text-fg active:scale-[0.98]">
        <Icon name="chevron" className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
        <span className="min-w-0 flex-1 truncate">Old</span>
        <span className="font-normal tabular-nums text-subtle">{count}</span>
      </button>
      {open && <div className="mt-2 space-y-2">{children}</div>}
    </div>
  );
}

function RobotCard({
  robot,
  current,
  overview,
  isAdmin,
  samePage,
  onSelect,
  onAsk,
}: {
  robot: ShellRobot;
  current: boolean;
  overview: boolean;
  isAdmin: boolean;
  samePage: string | null;
  onSelect: () => void;
  onAsk: () => void;
}) {
  if (robot.locked)
    return (
      <button type="button" onClick={onAsk} title="Request access" className="card-interactive flex w-full items-center gap-3 p-2 text-left opacity-45 hover:opacity-70 active:scale-[0.98]">
        <Picture url={robot.thumbUrl} className="h-12 w-12" />
        <span className="min-w-0 flex-1">
          <span translate="no" dir="auto" className="block truncate text-sm font-semibold">{robot.name}</span>
          <span className="block text-xs text-subtle">{robot.requested ? "Requested" : "No access"}</span>
        </span>
        <Icon name="lock" className="h-4 w-4 shrink-0" />
      </button>
    );
  return (
    <div className="relative">
      <FastLink
        href={(!current && samePage) || `/robots/${robot.id}`}
        aria-current={overview ? "page" : undefined}
        aria-pressed={current}
        data-selected={current}
        title={current ? "Open dashboard" : samePage ? "Switch to this robot" : "Select robot"}
        onClick={(e) => {
          // On a robot's page the link opens that page for this robot; elsewhere the first click
          // selects the robot without leaving the page. A new-tab click follows the link.
          if (current || samePage || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          onSelect();
        }}
        className="card-interactive group flex items-center gap-3 p-2"
      >
        <Picture url={robot.thumbUrl} className="h-12 w-12" />
        <div className="min-w-0 flex-1">
          <div translate="no" dir="auto" className="truncate text-sm font-semibold">{robot.name}</div>
          <div className="text-xs text-subtle tabular-nums">
            {robot.year}
            {robot.kind !== "robot_a" && <>, <span>{robotKindLabel(robot.kind)}</span></>}, <span>{`${robot.percent}% done`}</span>
          </div>
          <EditOnly>{robot.buildTeam && <div className="text-xs font-medium text-accent">Build Team&apos;s project</div>}</EditOnly>
        </div>
      </FastLink>
      <EditOnly>
        <span className="absolute top-1.5 right-1.5">
          <RobotSettings robot={robot} isAdmin={isAdmin} small />
        </span>
      </EditOnly>
    </div>
  );
}

// Where a system tile leads (Harel, 2026-11-09): from a CAD page to the system's CAD page, from a
// BOM page (a robot's dashboard or a system) to its BOM page; anywhere else it asks which.
const BOM_PAGE = /^\/robots\/[0-9a-f-]{36}(?:\/systems\/[0-9a-f-]{36})?\/?$/;
// `mains`: on a Prototypes entry, its main assemblies: the tile names the one this prototype is in.
function SystemTile({ robotId, system, mains, active, isAdmin, pathname }: { robotId: string; system: ShellSystem; mains?: ShellRobot["mains"]; active: boolean; isAdmin: boolean; pathname: string }) {
  const main = mains?.find((m) => m.id === system.main);
  const [asking, setAsking] = useState(false);
  const bom = `/robots/${robotId}/systems/${system.id}`;
  const cad = `${bom}/cad-review`;
  const inCad = pathname.includes("/cad-review");
  const ask = !inCad && !BOM_PAGE.test(pathname);
  useEffect(() => {
    if (!asking) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      setAsking(false);
    };
    const t = setTimeout(() => document.addEventListener("click", close), 0);
    document.addEventListener("keydown", close);
    return () => {
      clearTimeout(t);
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, [asking]);
  return (
    <div className="relative">
      {asking && (
        <div className="absolute inset-x-1 top-1/3 z-20 flex animate-pop gap-1 rounded-md border border-line bg-surface p-1 shadow-lg">
          <FastLink href={bom} className="btn h-9 flex-1 justify-center px-1 text-xs active:scale-[0.98]">
            BOM
          </FastLink>
          <FastLink href={cad} className="btn h-9 flex-1 justify-center px-1 text-xs active:scale-[0.98]">
            CAD
          </FastLink>
        </div>
      )}
      <FastLink
        href={inCad ? cad : bom}
        onClick={(e) => {
          if (!ask) return;
          e.preventDefault();
          setAsking(true);
        }}
        aria-current={active ? "page" : undefined}
        data-selected={active}
        className="card-interactive group block"
        title={system.name}
      >
        <span className="relative block">
          <Picture url={system.thumbUrl} className="aspect-square w-full rounded-none" />
          <span
            className={`absolute right-1.5 bottom-1.5 rounded-full px-1.5 py-px text-[0.625rem] font-bold tabular-nums ${
              system.percent === 100 ? "bg-accent text-white" : "bg-[#111318]/85 text-white"
            }`}
          >
            {system.percent}%
          </span>
        </span>
        <span translate="no" dir="auto" className={`block truncate px-2 py-1.5 text-xs font-medium ${active ? "text-accent" : "text-fg-2"}`}>{system.name}</span>
        {main && (
          <span className="-mt-1 block truncate px-2 pb-1.5 text-[0.625rem] text-subtle">
            In <span translate="no">{main.name}</span>
          </span>
        )}
      </FastLink>
      {system.sync.outdated && (
        <FastLink
          href={`/robots/${robotId}/systems/${system.id}?versions=1`}
          className="press absolute top-1.5 left-1.5 rounded-full bg-rose-500 px-1.5 py-px text-[0.625rem] font-bold text-white shadow-sm hover:bg-rose-600"
          title={
            system.sync.outdated === "reverted"
              ? "Reverted to an older version: some parts are behind the latest one. Open Versions."
              : "Some parts of the last update weren't committed yet. Open Versions."
          }
        >
          Outdated
        </FastLink>
      )}
      <EditOnly>
        <span className="absolute top-1.5 right-1.5">
          <SystemSettings robotId={robotId} system={system} mains={mains} isAdmin={isAdmin} small />
        </span>
      </EditOnly>
    </div>
  );
}

function Picture({ url, className }: { url: string | null; className: string }) {
  return (
    <span className={`thumb-well flex shrink-0 items-center justify-center rounded ${className}`}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links, not optimisable
        <img src={url} alt="" loading="lazy" className="h-full w-full object-contain p-1" />
      ) : (
        <span className="text-[0.625rem] text-muted">No image</span>
      )}
    </span>
  );
}
