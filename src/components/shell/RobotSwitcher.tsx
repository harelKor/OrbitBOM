"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { FastLink } from "@/components/ui/FastLink";
import { Icon } from "@/components/ui/Icon";
import { FOLDER_NAME_MAX, KEPT_FOLDERS, type FolderRow } from "@/config/robotFolders";
import { Popover } from "@/components/bom/Popover";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { safeAction } from "@/lib/safeAction";
import { addRobotFolder, deleteRobotFolder, moveRobotFolder, renameRobotFolder } from "@/app/(app)/robots/folderActions";
import { isProject, isPrototypes, robotKindLabel } from "@/config/robotKinds";
import { NewSystemButton } from "@/app/(app)/robots/[robotId]/NewSystemButton";
import { RobotSettings } from "@/app/(app)/robots/[robotId]/RobotSettings";
import { SystemSettings } from "@/app/(app)/robots/[robotId]/systems/[systemId]/SystemSettings";
import type { ShellRobot, ShellSystem } from "@/lib/data/shell";
import { EditOnly, useManage } from "./ModeContext";
import { CloseColumn } from "./LeftNav";
import { selectRobot, useRobotContext } from "./useRobotContext";

// Robots, and the active robot's systems, one click away on every page. In Edit mode each
// robot card and system tile has its settings gear in the corner. Clicking another robot on one of a
// robot's pages (dashboard, To Fab, Factory Fab, To Review, inventory) opens the same page for it at
// once (Harel, 2026-11-04); elsewhere (a system, a page without a robot) it selects the robot (side
// links and its systems follow it, the page stays). Clicking the selected one opens its dashboard.
const ROBOT_PAGE = /^\/robots\/[0-9a-f-]{36}((?:\/(?:fab|review|cad-review|assembly|assembly-parts|inventory|main|(?:factory|printing)(?:\/[\w-]+)?))?)\/?$/;
export function RobotSwitcher({ robots, folders, lastRobotId, isAdmin, onClose }: { robots: ShellRobot[]; folders: FolderRow[]; lastRobotId: string | null; isAdmin: boolean; onClose?: () => void }) {
  const { pathname, robot: current, systemId } = useRobotContext(robots, lastRobotId);
  const query = useSearchParams().toString();
  const page = pathname.match(ROBOT_PAGE);
  // The same page for another robot, or null where the page stays and only the pick changes.
  const samePage = (id: string) => (page ? `/robots/${id}${page[1]}${query ? `?${query}` : ""}` : null);
  const editing = useManage();
  // A robot whose folder was deleted meanwhile (or never existed) sits at the top.
  const known = new Set(folders.map((f) => f.key));
  const loose = robots.filter((r) => !r.folder || !known.has(r.folder));
  const expanded = current;
  const card = (r: ShellRobot) => (
    <RobotCard
      key={r.id}
      robot={r}
      current={r.id === current?.id}
      overview={r.id === current?.id && !systemId && !pathname.includes("/fab") && !pathname.includes("/factory") && !pathname.includes("/printing") && !pathname.includes("/review")}
      isAdmin={isAdmin}
      samePage={samePage(r.id)}
      folders={folders}
      onSelect={() => selectRobot(r.id)}
    />
  );

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div data-wco-bar="" data-wco-robots="" className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 bg-bar px-4 text-white">
        <span className="text-sm font-semibold">Robots</span>
        <span className="flex items-center gap-1">
          <EditOnly>
            <Link href="/robots/new" className="press rounded-md border border-white/40 px-2 py-1 text-xs font-semibold hover:bg-white/10">
              + New project
            </Link>
          </EditOnly>
          {onClose && <CloseColumn label="Hide the robots" onClick={onClose} />}
        </span>
      </div>
      <div className="space-y-2 p-2">
        {robots.length === 0 && <p className="px-2 py-4 text-sm text-subtle">No robots yet.</p>}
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
          <div className="grid grid-cols-2 gap-2">
            {expanded.systems.map((s) => (
              <SystemTile key={s.id} robotId={expanded.id} system={s} mains={isPrototypes(expanded.kind) ? expanded.mains : undefined} active={s.id === systemId} isAdmin={isAdmin} pathname={pathname} />
            ))}
          </div>
          {expanded.systems.length === 0 && <p className="px-2 text-xs text-subtle">{isPrototypes(expanded.kind) ? "No prototypes yet." : "No systems yet."}</p>}
        </div>
      )}

      {folders.map((f, i) => {
        const inside = robots.filter((r) => r.folder === f.key);
        // Empty folders show only in Edit mode, where they can be renamed or deleted.
        return inside.length > 0 || editing ? (
          <FolderSection
            key={f.key}
            folder={f.key}
            label={f.label}
            count={inside.length}
            holdsCurrent={inside.some((r) => r.id === current?.id)}
            edit={editing ? <FolderMenu folder={f} first={i === 0} last={i === folders.length - 1} count={inside.length} /> : null}
          >
            {inside.length ? inside.map((r) => card(r)) : <p className="px-2 text-xs text-subtle">Empty. Move a robot here from its gear.</p>}
          </FolderSection>
        ) : null;
      })}
      <EditOnly>
        <div className="border-t border-line p-2">
          <NewFolder />
        </div>
      </EditOnly>

    </div>
  );
}

// A folder of robots that folds open and closed; each browser remembers which are open (Harel,
// 2026-11-24). Until it has read that, a folder holding the selected robot is open and the rest are not.
const FOLDERS_KEY = "orbit-robot-folders";
function FolderSection({ folder, label, count, holdsCurrent, edit, children }: { folder: string; label: string; count: number; holdsCurrent: boolean; edit: React.ReactNode; children: React.ReactNode }) {
  const [saved, setSaved] = useState<boolean | null>(null);
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(FOLDERS_KEY) ?? "{}")[folder];
      // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only memory
      if (typeof v === "boolean") setSaved(v);
    } catch {}
  }, [folder]);
  const open = saved ?? holdsCurrent;
  const toggle = () => {
    setSaved(!open);
    try {
      const all = JSON.parse(localStorage.getItem(FOLDERS_KEY) ?? "{}");
      localStorage.setItem(FOLDERS_KEY, JSON.stringify({ ...all, [folder]: !open }));
    } catch {}
  };
  return (
    <div className="border-t border-line p-2">
      <div className="flex items-center gap-1">
        <button type="button" onClick={toggle} aria-expanded={open} className="press flex min-h-9 min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 text-left text-xs font-semibold text-muted hover:text-fg active:scale-[0.98]">
          <Icon name="chevron" className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
          <span translate="no" className="min-w-0 flex-1 truncate">{label}</span>
          <span className="font-normal tabular-nums text-subtle">{count}</span>
        </button>
        {edit}
      </div>
      {open && <div className="mt-2 space-y-2">{children}</div>}
    </div>
  );
}

// Edit mode's pencil on a folder (Harel, 2026-12-17): rename, move up / down, delete (its robots go
// back to the top; Old and Practice mean something and can only be renamed).
const FOLDER_PENCIL = "flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-fg active:scale-[0.98] pointer-coarse:h-9 pointer-coarse:w-9";
function FolderMenu({ folder, first, last, count }: { folder: FolderRow; first: boolean; last: boolean; count: number }) {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ error?: string }>, close?: () => void) =>
    start(async () => {
      const r = await safeAction(fn);
      if (r.error) toast(r.error, true);
      else close?.();
    });
  const kept = KEPT_FOLDERS.includes(folder.key);
  return (
    <Popover
      align="right"
      hideCaret
      width={260}
      triggerClassName={FOLDER_PENCIL}
      trigger={
        <>
          <Icon name="pencil" className="h-3.5 w-3.5" />
          <span className="sr-only">Edit folder {folder.label}</span>
        </>
      }
    >
      {(close) => (
        <div className="space-y-2 p-1">
          <form
            className="flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              const name = String(new FormData(e.currentTarget).get("name") ?? "");
              if (name.trim() !== folder.label) run(() => renameRobotFolder(folder.key, name), close);
              else close();
            }}
          >
            <input name="name" defaultValue={folder.label} maxLength={FOLDER_NAME_MAX} required aria-label="Folder name" className="input h-9 min-w-0 flex-1" autoFocus />
            <button className="btn btn-primary h-9 px-3 text-xs active:scale-[0.98]" disabled={pending}>
              Save
            </button>
          </form>
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" className="btn h-9 justify-center text-xs active:scale-[0.98]" disabled={first || pending} onClick={() => run(() => moveRobotFolder(folder.key, -1))}>
              Move up
            </button>
            <button type="button" className="btn h-9 justify-center text-xs active:scale-[0.98]" disabled={last || pending} onClick={() => run(() => moveRobotFolder(folder.key, 1))}>
              Move down
            </button>
          </div>
          {kept ? (
            <p className="px-1 text-xs text-subtle">{folder.key === "old" ? "Robots here are left out of pickers and background work" : "Practice robots go here"}, so this folder stays. You can rename it.</p>
          ) : (
            <button
              type="button"
              className="btn btn-danger h-9 w-full justify-center text-xs active:scale-[0.98]"
              disabled={pending}
              onClick={async () => {
                if (await askConfirm({ title: `Delete the folder "${folder.label}"?`, body: count ? `Its ${count === 1 ? "robot goes" : `${count} robots go`} back to the top of the panel.` : undefined, confirm: "Delete", danger: true }))
                  run(() => deleteRobotFolder(folder.key), close);
              }}
            >
              Delete folder
            </button>
          )}
        </div>
      )}
    </Popover>
  );
}

function NewFolder() {
  const [pending, start] = useTransition();
  return (
    <Popover
      hideCaret
      width={260}
      triggerClassName="press flex min-h-9 w-full items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-muted hover:text-fg active:scale-[0.98]"
      trigger={<>+ New folder</>}
    >
      {(close) => (
        <form
          className="flex gap-1.5 p-1"
          onSubmit={(e) => {
            e.preventDefault();
            const name = String(new FormData(e.currentTarget).get("name") ?? "");
            start(async () => {
              const r = await safeAction(() => addRobotFolder(name));
              if (r.error) toast(r.error, true);
              else close();
            });
          }}
        >
          <input name="name" maxLength={FOLDER_NAME_MAX} required placeholder="Folder name" aria-label="Folder name" className="input h-9 min-w-0 flex-1" autoFocus />
          <button className="btn btn-primary h-9 px-3 text-xs active:scale-[0.98]" disabled={pending}>
            Add
          </button>
        </form>
      )}
    </Popover>
  );
}

function RobotCard({
  robot,
  current,
  overview,
  isAdmin,
  samePage,
  folders,
  onSelect,
}: {
  robot: ShellRobot;
  current: boolean;
  overview: boolean;
  isAdmin: boolean;
  samePage: string | null;
  folders: FolderRow[];
  onSelect: () => void;
}) {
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
          <div translate="no" className="truncate text-sm font-semibold">{robot.name}</div>
          <div className="text-xs text-subtle tabular-nums">
            {robot.year}
            {robot.kind !== "robot_a" && `, ${robotKindLabel(robot.kind)}`}, {robot.percent}% done
          </div>
        </div>
      </FastLink>
      <EditOnly>
        <span className="absolute top-1.5 right-1.5">
          <RobotSettings robot={robot} folders={folders} isAdmin={isAdmin} small />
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
        <span translate="no" className={`block truncate px-2 py-1.5 text-xs font-medium ${active ? "text-accent" : "text-fg-2"}`}>{system.name}</span>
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
