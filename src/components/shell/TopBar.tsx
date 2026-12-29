"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useFilters } from "./FilterContext";
import { Icon } from "@/components/ui/Icon";
import { ScanAnywhereButton } from "@/components/scan/ScanAnywhereButton";
import { HelpButton } from "@/components/tutorials/HelpButton";
import { Brand } from "./Brand";
import { ModeToggle, useMode } from "./ModeContext";
import { SearchDropdown } from "./SearchDropdown";
import { UndoRedo } from "./UndoRedo";

// The two panel buttons (pages on the left, robots on the right) match the Undo/Redo squares.
// 36px on touch screens: the bar's menus are tapped all day in the shop. They're the same at every
// width, as on a phone: on wide screens they collapse and reopen the columns (Harel, 2026-11-04).
const square = "press h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/30 hover:bg-white/10 pointer-coarse:h-9 pointer-coarse:w-9";
// An admin's bar also holds the mode switch: on phones its buttons are a little narrower (25px on
// a 360px screen, as tall as ever) so all of them, Scan too, stay on one line (Harel, 2026-12-23).
const NARROW = "max-sm:w-[clamp(1.5rem,6.9vw,2.25rem)]!";

export function TopBar({ onMenu, onRobots, navHidden, robotsHidden }: { onMenu: () => void; onRobots: () => void; navHidden: boolean; robotsHidden: boolean }) {
  const pathname = usePathname();
  const { isAdmin } = useMode();
  const narrow = isAdmin ? NARROW : "";
  const { filters, setFilters } = useFilters();
  const search = useRef<HTMLInputElement>(null);
  const header = useRef<HTMLElement>(null);
  // On the robot pages the search also filters the page's parts. On a PC it's on every page and
  // opens a dropdown of matching parts and inventory items (Harel, 2026-11-04); phones show it on
  // the robot pages, and elsewhere behind a search button that opens it (a short dropdown,
  // SearchDropdown), so Home, Inventory and Orders can search too.
  // Not on the CAD page: its 3D view needs the height, and the search doesn't filter it (Harel,
  // 2026-11-19); phones keep the search button there.
  const partPages = pathname.startsWith("/robots/") && pathname !== "/robots/new" && !/\/cad-review\/?$/.test(pathname);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const shown = partPages || phoneOpen;
  // A new page puts the button back.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    if (phoneOpen) setPhoneOpen(false);
  }
  // The search is for the page it was typed on: kept, the next page looked empty for no visible
  // reason (Harel, 2026-12-29). A reload keeps it; Material and Process stay from page to page.
  const searchedOn = useRef(pathname);
  useEffect(() => {
    if (searchedOn.current === pathname) return;
    searchedOn.current = pathname;
    setFilters({ q: "" });
  }, [pathname, setFilters]);
  useEffect(() => {
    if (phoneOpen) search.current?.focus();
  }, [phoneOpen]);
  const [dropdown, setDropdown] = useState(false);
  const closeDropdown = useCallback(() => setDropdown(false), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // The bar wraps to more rows on narrow screens; --topbar-h lets sticky strips sit right under it.
  useEffect(() => {
    const el = header.current;
    if (!el) return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty("--topbar-h", `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Above the pages' own sticky rows (z-20): the search's results open out of it, over them.
  return (
    <header ref={header} data-wco-bar="" className={`sticky top-0 z-30 flex min-h-11 flex-wrap items-center bg-bar py-1 ${isAdmin ? "gap-1 px-1.5" : "gap-1.5 px-3"} sm:gap-2 sm:px-4 text-white shadow-[0_2px_8px_rgba(0,0,120,0.25)] md:px-6`}>
      {/* Each panel's button goes while its column is open: the column's × closes it (Harel, 2026-12-25). */}
      <button onClick={onMenu} className={`${square} ${narrow} flex ${navHidden ? "" : "lg:hidden"}`} aria-label="Pages" title={navHidden ? "Show pages" : "Pages"}>
        ☰
      </button>
      {/* The mark stays on screen whenever the left panel isn't showing it. */}
      <div className={navHidden ? "" : "lg:hidden"}>
        <Brand compact small={isAdmin} />
      </div>
          {/* On phones the search takes its own row under the buttons, so the buttons fit one row. */}
          <div className={`relative min-w-40 flex-1 max-sm:order-last max-sm:basis-full md:max-w-sm ${navHidden ? "" : "lg:ml-24"} ${shown ? "" : "max-md:hidden"}`}>
            <input
              ref={search}
              value={filters.q}
              onChange={(e) => {
                setFilters({ q: e.target.value });
                setDropdown(true);
              }}
              onFocus={() => setDropdown(true)}
              onBlur={() => {
                if (!partPages && !filters.q) setPhoneOpen(false);
              }}
              placeholder="Search parts, inventory, pages, help"
              className={`input border-white bg-white text-[#111318] ${filters.q ? "pr-9 sm:pr-[5.5rem]" : "sm:pr-20"}`}
            />
            {/* Right edge of the box: the shortcut hint, then the clear button in the far corner. */}
            <div className="absolute inset-y-0 right-1.5 flex items-center gap-1.5">
              <kbd className="pointer-events-none rounded max-sm:hidden border border-line-strong px-1.5 text-[0.6875rem] text-subtle">Ctrl K</kbd>
              {filters.q && (
                <button
                  type="button"
                  onClick={() => {
                    setFilters({ q: "" });
                    setDropdown(false);
                    search.current?.focus();
                  }}
                  aria-label="Clear search"
                  title="Clear search"
                  className="press flex h-6 w-6 items-center justify-center rounded-md border border-line-strong bg-raised text-muted pointer-coarse:h-8 pointer-coarse:w-8 hover:border-accent hover:bg-accent hover:text-white active:scale-[0.98]"
                >
                  <Icon name="close" className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <SearchDropdown q={filters.q} open={dropdown} onClose={closeDropdown} input={search} />
          </div>
      {/* Scan a part from any page (Harel, 2026-12-28): beside the search box on a PC, with the buttons on phones. */}
      <ScanAnywhereButton className={`${square} flex max-md:hidden`} />
      <div className={`ml-auto flex items-center ${isAdmin ? "gap-1" : "gap-1.5"} sm:gap-2`}>
        {!shown && (
          <button onClick={() => setPhoneOpen(true)} className={`${square} ${narrow} flex md:hidden`} aria-label="Search parts and inventory" title="Search">
            <Icon name="search" className="h-5 w-5" />
          </button>
        )}
        <ScanAnywhereButton className={`${square} ${narrow} flex md:hidden`} />
        <UndoRedo className={narrow} />
        {/* Help for what's on screen: the page's tutorial, or the open window's (Harel, 2026-12-01). */}
        <HelpButton className={`${square} ${narrow} flex`} />
        <ModeToggle />
        {/* Not a second ☰: this one opens the robots and systems, the left one the pages. */}
        <button onClick={onRobots} className={`${square} ${narrow} flex ${robotsHidden ? "" : "xl:hidden"}`} aria-label="Projects and systems" title={robotsHidden ? "Show projects and systems" : "Projects and systems"}>
          <Icon name="layers" className="h-5 w-5" />
        </button>
      </div>
    </header>
  );
}

