"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { WAITING_EVENT } from "@/app/(app)/members/WaitingCount";
import { CATEGORY_GROUPS } from "@/config/inventory";
import { FACTORY_FAB_MACHINES, MACHINES, PRINTERS, areaOfMachine } from "@/config/machines";
import type { ShellCategory, ShellRobot } from "@/lib/data/shell";
import { Brand } from "./Brand";
import { Icon, type IconName } from "@/components/ui/Icon";
import { FastLink, ShallowLink } from "@/components/ui/FastLink";
import { useManage, useMode } from "./ModeContext";
import { useRobotContext } from "./useRobotContext";
import { useArrivals } from "./Arrivals";
import { InstallApp } from "./InstallApp";
import { AppearanceControls } from "./Appearance";

export function LeftNav({
  robots,
  lastRobotId,
  categories,
  member,
  onClose,
}: {
  robots: ShellRobot[];
  lastRobotId: string | null;
  categories: ShellCategory[];
  member: { isAdmin: boolean; owner?: boolean };
  onClose?: () => void; // hides the column, from the column itself (Harel, 2026-12-20)
}) {
  const canManage = useManage();
  // New parts this member hasn't seen glow in their pages' links (src/lib/seen.ts).
  const arrivals = useArrivals();
  const waiting = useWaiting(member.isAdmin);
  const { pathname, robot } = useRobotContext(robots, lastRobotId);
  const query = useSearchParams();
  const machine = query.get("machine");
  const base = robot ? `/robots/${robot.id}` : null;
  const onFab = !!base && pathname.startsWith(`${base}/fab`);
  const [toggled, setToggled] = useState<boolean | null>(null);
  const fabOpen = toggled ?? onFab;
  const onCots = pathname.startsWith("/cots");
  const [cotsToggled, setCotsToggled] = useState<boolean | null>(null);
  const cotsOpen = cotsToggled ?? onCots;
  const onInventory = pathname.startsWith("/inventory");
  const [inventoryToggled, setInventoryToggled] = useState<boolean | null>(null);
  const inventoryOpen = inventoryToggled ?? onInventory;
  // A group folder starts open while one of its categories (or the group itself) is showing.
  const [groupToggled, setGroupToggled] = useState<Record<string, boolean>>({});
  const shownCategory = pathname.startsWith("/inventory/c/") ? categories.find((c) => pathname === `/inventory/c/${c.id}`) : undefined;
  const shownGroup = pathname === "/inventory" ? query.get("group") : (shownCategory?.group ?? null);

  return (
    <div className="flex h-full flex-col">
      {/* Narrower than the full mark, only the round logo stays. */}
      <div data-wco-bar="" className="flex min-h-11 items-center overflow-visible bg-bar px-3 @max-[13.5rem]:[&_a>span]:hidden">
        <Brand />
        {onClose && <CloseColumn label="Hide the pages" onClick={onClose} />}
      </div>
      {/* The column's edge line starts under the blue bar, so it never runs through the logo. The
          links zoom when the column is dragged wider than they need (Shell's NavResizer); the
          logo bar doesn't, so it stays level with the top bar. Dragged narrower than 10rem only
          the icons stay (each link keeps its name as a tooltip). */}
      <div data-nav-body style={{ zoom: "var(--nav-zoom, 1)" }} className="flex min-h-0 flex-1 flex-col border-r border-line max-lg:overflow-y-auto">
        {/* In the phone's drawer everything scrolls as one: an open Appearance left the links a sliver. */}
        <nav className="flex-1 space-y-0.5 overflow-x-hidden overflow-y-auto p-2 text-sm max-lg:flex-none max-lg:overflow-visible">
          {/* The groups are Harel's (2026-12-25): what everyone opens on top, then by the work. */}
          <Item href="/" icon="home" active={pathname === "/"}>
            Home
          </Item>
          <Item
            href={base}
            icon="gauge"
            active={!!base && (pathname === base || (pathname.startsWith(`${base}/systems`) && !pathname.endsWith("/cad-review")))}
          >
            Robot Dashboard
          </Item>
          <div>
            <div className="relative flex items-center">
              <Item href="/inventory" icon="box" active={pathname === "/inventory"} className="flex-1 pr-8 pointer-coarse:pr-11">
                Inventory
              </Item>
              <button
                onClick={() => setInventoryToggled(!inventoryOpen)}
                aria-expanded={inventoryOpen}
                aria-label={inventoryOpen ? "Hide inventory categories" : "Show inventory categories"}
                className={CHEVRON}
              >
                <Icon name="chevron" className={`h-4.5 w-4.5 transition-transform duration-150 ${inventoryOpen ? "rotate-90" : ""}`} />
              </button>
            </div>
            {inventoryOpen && (
              <div className="mt-0.5 mb-1 ml-5 @max-[10rem]:hidden space-y-px border-l border-line pl-2">
                {CATEGORY_GROUPS.map((g) => {
                  const children = categories.filter((c) => c.group === g.id);
                  const open = groupToggled[g.id] ?? shownGroup === g.id;
                  const active = pathname === "/inventory" && query.get("group") === g.id;
                  return (
                    <div key={g.id}>
                      <div className="relative flex items-center">
                        <ShallowLink
                          href={`/inventory?group=${g.id}`}
                          className={`press flex flex-1 items-center gap-2 rounded-md py-1 pr-7 pl-2 text-xs pointer-coarse:min-h-9 pointer-coarse:pr-10 ${
                            active ? SUB_ACTIVE : "text-fg-2 hover:bg-raised hover:text-fg"
                          }`}
                        >
                          <span translate="no" dir="auto" className="truncate">{g.label}</span>
                          {children.length > 0 && <Count n={children.length} className="ml-auto" />}
                        </ShallowLink>
                        {children.length > 0 && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              e.preventDefault();
                              setGroupToggled((t) => ({ ...t, [g.id]: !open }));
                            }}
                            aria-expanded={open}
                            aria-label={`${open ? "Hide" : "Show"} ${g.label} categories`}
                            className="press absolute right-0 flex h-6 w-6 items-center justify-center rounded-md text-subtle hover:bg-line hover:text-fg pointer-coarse:h-9 pointer-coarse:w-9"
                          >
                            <Icon name="chevron" className={`h-3.5 w-3.5 transition-transform duration-150 ${open ? "rotate-90" : ""}`} />
                          </button>
                        )}
                      </div>
                      {open && (
                        <div className="mt-px mb-1 ml-3 space-y-px border-l border-line pl-2">
                          {children.map((c) => (
                            <FastLink
                              key={c.id}
                              href={`/inventory/c/${c.id}`}
                              aria-current={shownCategory?.id === c.id ? "page" : undefined}
                              className={`press block truncate rounded-md px-2 py-0.5 text-[0.6875rem] pointer-coarse:py-2.5 pointer-coarse:text-xs ${
                                shownCategory?.id === c.id ? SUB_ACTIVE : "text-muted hover:bg-raised hover:text-fg"
                              }`}
                              translate="no" dir="auto"
                            >
                              {c.label}
                            </FastLink>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <NavGroup id="make" label="Make">
          <div>
            <div className="relative flex items-center">
              <Item href={base && `${base}/fab`} icon="fab" active={onFab && !machine} glow={!!robot && arrivals.page(`fab:${robot.id}`)} className="flex-1 pr-14 pointer-coarse:pr-[4.5rem]">
                Shop Fab
              </Item>
              {base && (
                <>
                  {robot!.fab.total > 0 && <Count n={robot!.fab.total} className="pointer-events-none absolute right-9 @max-[10rem]:hidden pointer-coarse:right-11" />}
                  <button
                    onClick={() => setToggled(!fabOpen)}
                    aria-expanded={fabOpen}
                    aria-label={fabOpen ? "Hide processes" : "Show processes"}
                    className={CHEVRON}
                  >
                    <Icon name="chevron" className={`h-4.5 w-4.5 transition-transform duration-150 ${fabOpen ? "rotate-90" : ""}`} />
                  </button>
                </>
              )}
            </div>
            {base && fabOpen && (
              <div className="mt-0.5 mb-1 ml-5 @max-[10rem]:hidden space-y-px border-l border-line pl-2">
                {/* A factory's or team printer's parts are on Factory Fab or 3D Printing, below. */}
                {MACHINES.filter((m) => !areaOfMachine(m.id)).map((m) => {
                  const n = robot!.fab.byMachine[m.id] ?? 0;
                  const active = onFab && machine === m.id;
                  return (
                    <ShallowLink
                      key={m.id}
                      href={`${base}/fab?machine=${m.id}`}
                      className={`press flex items-center gap-2 rounded-md px-2 py-1 text-xs pointer-coarse:min-h-9 ${
                        active ? SUB_ACTIVE : n ? "text-fg-2 hover:bg-raised hover:text-fg" : "text-subtle hover:bg-raised hover:text-fg-2"
                      }`}
                    >
                      <span className={`truncate ${arrivals.tab(`fab:${robot!.id}`, m.id) ? "arrival-text" : ""}`}>{m.name}</span>
                      {n > 0 && <Count n={n} className="ml-auto" />}
                    </ShallowLink>
                  );
                })}
              </div>
            )}
          </div>
          <AreaNav
            base={base && `${base}/printing`}
            pathname={pathname}
            icon="printer"
            label="3D Printing"
            what="printers"
            machines={PRINTERS}
            total={robot?.print.total ?? 0}
            counts={robot?.print.byPrinter ?? {}}
            glowOf={(id) => !!robot && arrivals.page(`print:${robot.id}:${id}`)}
          />
          <AreaNav
            base={base && `${base}/factory`}
            pathname={pathname}
            icon="factory"
            label="Factory Fab"
            what="factories"
            machines={FACTORY_FAB_MACHINES}
            total={robot?.factory.total ?? 0}
            counts={robot?.factory.byFactory ?? {}}
            glowOf={(id) => !!robot && arrivals.page(`factory:${robot.id}:${id}`)}
          />
          </NavGroup>
          <NavGroup id="stock" label="Stock & orders">
          <div>
            <div className="relative flex items-center">
              <Item href="/cots" icon="cart" active={pathname === "/cots"} glow={arrivals.page("cots:released") || arrivals.page("cots:order")} className="flex-1 pr-8 pointer-coarse:pr-11">
                Orders
              </Item>
              <button
                onClick={() => setCotsToggled(!cotsOpen)}
                aria-expanded={cotsOpen}
                aria-label={cotsOpen ? "Hide Orders lists" : "Show Orders lists"}
                className={CHEVRON}
              >
                <Icon name="chevron" className={`h-4.5 w-4.5 transition-transform duration-150 ${cotsOpen ? "rotate-90" : ""}`} />
              </button>
            </div>
            {cotsOpen && (
              <div className="mt-0.5 mb-1 ml-5 @max-[10rem]:hidden space-y-px border-l border-line pl-2">
                {[
                  { href: "/cots/released", name: "Released", page: "cots:released" },
                  { href: "/cots/order-list", name: "Order List", page: "cots:order" },
                  { href: "/cots/history", name: "Order History", page: null },
                ].map((l) => (
                  <FastLink
                    key={l.href}
                    href={l.href}
                    className={`press flex items-center gap-2 rounded-md px-2 py-1 text-xs pointer-coarse:min-h-9 ${
                      pathname === l.href ? SUB_ACTIVE : "text-fg-2 hover:bg-raised hover:text-fg"
                    }`}
                  >
                    <span className={l.page && arrivals.page(l.page) ? "arrival-text" : undefined}>{l.name}</span>
                  </FastLink>
                ))}
              </div>
            )}
          </div>
          <Item href={base && `${base}/inventory`} icon="layers" active={!!base && pathname === `${base}/inventory`}>
            Robot inventory
          </Item>
          {/* Parts lent to other teams or taken for something else (Harel, 2026-12-04 and 2026-12-27). */}
          <Item href="/inventory/lending" icon="lend" active={pathname.startsWith("/inventory/lending")}>
            Lent items
          </Item>
          </NavGroup>
          <NavGroup id="design" label="Design">
          <Item href={base && `${base}/cad-review`} icon="gears" active={pathname.includes("/cad-review")}>
            CAD
          </Item>
          {/* Was To Review, near the top (Harel, 2026-11-11). */}
          <div className="relative flex items-center">
            <Item href={base && `${base}/review`} icon="review" active={!!base && pathname.startsWith(`${base}/review`)} className="flex-1 pr-14 pointer-coarse:pr-[4.5rem]">
              AI review
            </Item>
            {base && robot!.review > 0 && <Count n={robot!.review} className="pointer-events-none absolute right-8 @max-[10rem]:hidden" />}
          </div>
          <Item href="/ai-logs" icon="spark" active={pathname.startsWith("/ai-logs")}>
            AI logs
          </Item>
          </NavGroup>
          <NavGroup id="robot" label="Robot">
          <Item href={base && `${base}/assembly`} icon="screw" active={pathname.endsWith("/assembly")}>
            Assembly
          </Item>
          {/* Once Claude sent its wiring (plan/robot-wiring.md); before an admin shows it, only for admins. */}
          {base && (robot!.wiring === "shown" || (robot!.wiring && canManage)) && (
            <Item href={`${base}/wiring`} icon="bolt" active={pathname.endsWith("/wiring")}>
              Wiring
            </Item>
          )}
          {/* What broke on it and why: only a robot that's playing (Harel, 2026-12-24). */}
          {base && robot!.phase === "playing" && (
            <div className="relative flex items-center">
              <Item href={`${base}/issues`} icon="alert" active={pathname.startsWith(`${base}/issues`)} className="flex-1 pr-14 pointer-coarse:pr-[4.5rem]">
                Issues
              </Item>
              {robot!.issues > 0 && <Count n={robot!.issues} className="pointer-events-none absolute right-8 @max-[10rem]:hidden" />}
            </div>
          )}
          {/* What's packed for a competition (Harel, 2026-12-24). */}
          <Item href="/pit" icon="list" active={pathname.startsWith("/pit")}>
            Pit
          </Item>
          </NavGroup>
        </nav>
        <InstallApp />
        <AppearanceSection />
        <div className="space-y-0.5 border-t border-line p-2 text-sm">
          {/* How to use every page, with videos (Harel, 2026-12-01). */}
          <Item href="/tutorials" icon="help" active={pathname.startsWith("/tutorials")}>
            Tutorials
          </Item>
          <div className="relative flex items-center">
            <Item href="/members" icon="users" active={pathname.startsWith("/members")} className={waiting > 0 ? "flex-1 pr-14 pointer-coarse:pr-[4.5rem]" : "flex-1"}>
              Members
            </Item>
            {waiting > 0 && <Count n={waiting} className="pointer-events-none absolute right-8 @max-[10rem]:hidden" />}
          </div>
          <Item href="/profile" icon="user" active={pathname.startsWith("/profile")}>
            Profile
          </Item>
          {/* Only the owner's (Harel, 2026-12-31). */}
          {member.owner && (
            <Item href="/activity" icon="clock" active={pathname.startsWith("/activity")}>
              Activity
            </Item>
          )}
          {canManage && (
            <Item href="/settings" icon="gear" active={pathname.startsWith("/settings")}>
              Settings
            </Item>
          )}
        </div>
      </div>
    </div>
  );
}

// A picked sub-link: the accent on the light column (white text vanished on white), white on dark.
const SUB_ACTIVE = "bg-accent/15 font-semibold text-accent dark:text-white";
// The open / close arrows beside Shop Fab, 3D Printing, Factory Fab, Orders and Inventory.
const CHEVRON = "press absolute right-0 flex h-8 w-8 items-center justify-center rounded-md text-subtle hover:bg-line hover:text-fg @max-[10rem]:hidden pointer-coarse:h-10 pointer-coarse:w-10";

// The join and project requests waiting for an admin, asked on load and when the window comes back
// (at most twice a minute); the Members page says the new number after each approval.
const WAITING_GAP_MS = 30_000;
function useWaiting(isAdmin: boolean) {
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    if (!isAdmin) return;
    let asked = 0;
    let turn = 0; // an answer older than what the page said is dropped
    const ask = async () => {
      if (document.visibilityState !== "visible" || Date.now() - asked < WAITING_GAP_MS) return;
      asked = Date.now();
      const mine = ++turn;
      try {
        const res = await fetch("/api/members/waiting", { cache: "no-store" });
        const n = res.ok ? (await res.json()).waiting : null;
        if (mine === turn && typeof n === "number") setWaiting(n);
      } catch {} // offline: asked again when the window comes back
    };
    const told = (e: Event) => {
      turn++;
      setWaiting((e as CustomEvent<number>).detail);
    };
    void ask();
    window.addEventListener(WAITING_EVENT, told);
    window.addEventListener("focus", ask);
    document.addEventListener("visibilitychange", ask);
    return () => {
      turn++;
      window.removeEventListener(WAITING_EVENT, told);
      window.removeEventListener("focus", ask);
      document.removeEventListener("visibilitychange", ask);
    };
  }, [isAdmin]);
  return waiting;
}

// A group of pages in the menu: its name folds it, in the team's yellow and without an icon, so it
// doesn't look like a page (Harel, 2026-12-25). Each browser remembers which are folded. Once the
// column shows only icons the name is a thin line and every page shows.
const FOLDED_KEY = "orbit-nav-folded:";
// The other team's group starts folded (Harel, 2026-12-31): Design for the Build Team, Make for the
// CAD Team; a tap opens it and the browser remembers that as for any group.
const OTHER_TEAMS: Record<string, string[]> = { build: ["design"], cad: ["make"] };
function NavGroup({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  const { mode } = useMode();
  const folded = OTHER_TEAMS[mode]?.includes(id) ?? false;
  const [open, setOpen] = useState(!folded);
  useEffect(() => {
    try {
      const kept = localStorage.getItem(FOLDED_KEY + id);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only memory
      setOpen(kept === null ? !folded : kept !== "1");
    } catch {}
  }, [id, folded]);
  const toggle = () => {
    setOpen(!open);
    try {
      localStorage.setItem(FOLDED_KEY + id, open ? "1" : "0");
    } catch {}
  };
  return (
    <div className="pt-2 @max-[10rem]:my-1.5 @max-[10rem]:border-t @max-[10rem]:border-line @max-[10rem]:pt-1">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="press flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[0.6875rem] font-bold tracking-wider text-warn uppercase hover:bg-raised @max-[10rem]:hidden pointer-coarse:min-h-9"
      >
        <Icon name="chevron" className={`h-3 w-3 shrink-0 transition-transform duration-150 ${open ? "rotate-90" : ""}`} />
        {label}
      </button>
      <div className={`space-y-0.5 ${open ? "" : "hidden @max-[10rem]:block"}`}>{children}</div>
    </div>
  );
}

function Count({ n, className = "" }: { n: number; className?: string }) {
  return (
    <span className={`rounded-full bg-raised px-1.5 text-[0.625rem] leading-4 font-semibold text-fg-2 tabular-nums ${className}`}>{n}</span>
  );
}

function Item({
  href,
  icon,
  active = false,
  glow = false,
  className = "",
  children,
}: {
  href: string | null;
  icon: IconName;
  active?: boolean;
  glow?: boolean; // new parts arrived there since this member last looked (src/lib/seen.ts)
  className?: string;
  children: React.ReactNode;
}) {
  const cls = `press relative flex items-center gap-2.5 rounded-md px-3 py-1.5 pointer-coarse:min-h-10 ${className}`;
  // Cut short with an ellipsis in a narrowed column; screen readers only once just icons show.
  const name = <span className={`truncate @max-[10rem]:sr-only ${glow ? "arrival-text" : ""}`}>{children}</span>;
  if (!href)
    return (
      <span className={`${cls} cursor-default text-faint`} title="Create a robot first">
        <Icon name={icon} />
        {name}
      </span>
    );
  return (
    <FastLink
      href={href}
      aria-current={active ? "page" : undefined}
      title={typeof children === "string" ? children : undefined}
      className={`${cls} ${active ? "bg-accent/10 font-semibold text-accent" : "text-muted hover:bg-raised hover:text-fg"}`}
    >
      {active && <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-accent" />}
      <Icon name={icon} className={`h-4 w-4 shrink-0 ${active ? "text-accent-hover" : ""} ${glow ? "arrival-text" : ""}`} />
      {name}
    </FastLink>
  );
}

// 3D Printing and Factory Fab: the page, its count, and a dropdown of its printers or factories
// with theirs (Harel, 2026-11-04).
function AreaNav({
  base,
  pathname,
  icon,
  label,
  what,
  machines,
  total,
  counts,
  glowOf,
}: {
  base: string | null;
  pathname: string;
  icon: IconName;
  label: string;
  what: string;
  machines: readonly { id: string; name: string }[];
  total: number;
  counts: Record<string, number>;
  glowOf: (machineId: string) => boolean; // that printer's or factory's page has unseen new parts
}) {
  const on = !!base && pathname.startsWith(base);
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? on;
  return (
    <div>
      <div className="relative flex items-center">
        <Item href={base} icon={icon} active={!!base && pathname === base} glow={machines.some((m) => glowOf(m.id))} className="flex-1 pr-14 pointer-coarse:pr-[4.5rem]">
          {label}
        </Item>
        {base && (
          <>
            {total > 0 && <Count n={total} className="pointer-events-none absolute right-9 @max-[10rem]:hidden pointer-coarse:right-11" />}
            <button
              onClick={() => setToggled(!open)}
              aria-expanded={open}
              aria-label={open ? `Hide ${what}` : `Show ${what}`}
              className={CHEVRON}
            >
              <Icon name="chevron" className={`h-4.5 w-4.5 transition-transform duration-150 ${open ? "rotate-90" : ""}`} />
            </button>
          </>
        )}
      </div>
      {base && open && (
        <div className="mt-0.5 mb-1 ml-5 @max-[10rem]:hidden space-y-px border-l border-line pl-2">
          {machines.map((m) => {
            const n = counts[m.id] ?? 0;
            const href = `${base}/${m.id}`;
            return (
              <FastLink
                key={m.id}
                href={href}
                className={`press flex items-center gap-2 rounded-md px-2 py-1 text-xs pointer-coarse:min-h-9 ${
                  pathname === href ? SUB_ACTIVE : n ? "text-fg-2 hover:bg-raised hover:text-fg" : "text-subtle hover:bg-raised hover:text-fg-2"
                }`}
              >
                <span className={`truncate ${glowOf(m.id) ? "arrival-text" : ""}`}>{m.name}</span>
                {n > 0 && <Count n={n} className="ml-auto" />}
              </FastLink>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Card size, Card text, Grayscale and Colour, folded away under the links (Harel, 2026-12-16: moved
// here from the bottom of the robots panel to give the robots room). A <details>, so the sliders
// stay mounted while it's closed: their Ctrl / Shift + wheel and pinch gestures work either way.
// Each browser remembers whether it's open.
const APPEARANCE_OPEN_KEY = "orbit-appearance-open";
function AppearanceSection() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only memory
      setOpen(localStorage.getItem(APPEARANCE_OPEN_KEY) === "1");
    } catch {}
  }, []);
  return (
    <details
      open={open}
      onToggle={(e) => {
        const now = e.currentTarget.open;
        setOpen(now);
        try {
          localStorage.setItem(APPEARANCE_OPEN_KEY, now ? "1" : "0");
        } catch {}
      }}
      className="group border-t border-line p-2 text-sm"
    >
      <summary className="press flex cursor-pointer list-none items-center gap-2.5 rounded-md px-3 py-1.5 text-muted hover:bg-raised hover:text-fg pointer-coarse:min-h-10 [&::-webkit-details-marker]:hidden" title="Appearance">
        <Icon name="sun" className="h-4 w-4 shrink-0" />
        <span className="flex-1 truncate @max-[10rem]:sr-only">Appearance</span>
        <Icon name="chevron" className="h-3.5 w-3.5 shrink-0 text-subtle transition-transform group-open:rotate-90 @max-[10rem]:hidden" />
      </summary>
      <AppearanceControls className="space-y-3 px-1 pt-2 pb-1" />
    </details>
  );
}

// A column's own ✕ (the left pages, the Robots): the top bar's buttons can sit behind a 3D view
// or a panel opened over the page, so each column closes from itself too (Harel, 2026-12-20).
export function CloseColumn({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="press ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white/80 hover:bg-white/15 hover:text-white active:scale-[0.98] pointer-coarse:h-9 pointer-coarse:w-9">
      <Icon name="close" className="h-4 w-4" />
    </button>
  );
}
