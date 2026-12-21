"use client";

import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "@/components/ui/Icon";

// The BOM pages' right-click menu (Harel, 2026-12-21): Bulk edit, Merge parts, Drawings, Naming
// and + Manual part live here instead of on the toolbar. A right click on a part card starts the
// mode with that part already picked. Where there's no right click (phones and tablets), the
// toolbar's ⋯ opens the same menu. Fields, links, selected text and Shift + right click keep the
// browser's own menu.

export type BomMenuItem = { key: string; label: string; icon: IconName; hint?: string; section?: boolean; onPick: (partId: string | null) => void };

type Open = { x: number; y: number; partId: string | null; extra?: React.ReactNode };

const NATIVE = "input, textarea, select, [contenteditable], a[href], dialog, [role=dialog]";

export function useBomMenu(items: BomMenuItem[]) {
  const [open, setOpen] = useState<Open | null>(null);
  const onContextMenu = (e: React.MouseEvent) => {
    const t = e.target as Element;
    if (!items.length || e.shiftKey || t.closest?.(NATIVE) || (window.getSelection()?.toString() ?? "") !== "") return;
    e.preventDefault();
    const partId = t.closest?.('[id^="part-"]')?.id.slice("part-".length) ?? null;
    setOpen({ x: e.clientX, y: e.clientY, partId });
  };
  // From the toolbar's ⋯: `extra` (the toolbar's filters that didn't fit) shows above the items.
  const openFrom = (el: HTMLElement, extra?: React.ReactNode) => {
    const r = el.getBoundingClientRect();
    setOpen({ x: r.right, y: r.bottom + 4, partId: null, extra });
  };
  const menu = open ? <Menu at={open} items={items} onClose={() => setOpen(null)} /> : null;
  return { onContextMenu, openFrom, menu };
}

function Menu({ at, items, onClose }: { at: Open; items: BomMenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: at.x, top: at.y });
  // Kept inside the screen: flipped left / up when it would run off the edge.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const left = at.x + width > innerWidth - 8 ? Math.max(8, at.x - width) : at.x;
    const top = at.y + height > innerHeight - 8 ? Math.max(8, at.y - height) : at.y;
    setPos({ left, top });
    el.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }, [at]);
  useEffect(() => {
    // A filter's own dropdown (a portalled Popover panel, role=dialog) belongs to the menu too.
    const inside = (t: EventTarget | null) => ref.current?.contains(t as Node) || !!(t as Element | null)?.closest?.("[role=dialog]");
    const away = (e: Event) => !inside(e.target) && onClose();
    const scrolled = (e: Event) => !inside(e.target) && onClose();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const list = [...(ref.current?.querySelectorAll<HTMLElement>("button") ?? [])];
        const i = list.indexOf(document.activeElement as HTMLElement);
        list[(i + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length]?.focus();
      }
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("contextmenu", away, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("scroll", scrolled, true);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("contextmenu", away, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("scroll", scrolled, true);
    };
  }, [onClose]);
  return createPortal(
    <div
      ref={ref}
      role="menu"
      style={pos}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[60] min-w-52 rounded-xl border border-line-strong bg-surface p-1.5 text-sm text-fg shadow-[0_16px_40px_-12px_rgba(17,19,24,0.45)]"
    >
      {at.extra && (
        <>
          {at.extra}
          {items.length > 0 && <div role="separator" className="mx-2 my-1 border-t border-line" />}
        </>
      )}
      {items.map((it, i) => (
        <Fragment key={it.key}>
        {/* A line before each group of items (modes, tools, 3D). */}
        {it.section && i > 0 && <div role="separator" className="mx-2 my-1 border-t border-line" />}
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            it.onPick(at.partId);
          }}
          className="press flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left outline-none hover:bg-raised focus-visible:bg-raised active:scale-[0.98] pointer-coarse:min-h-11"
        >
          <Icon name={it.icon} className="h-4 w-4 shrink-0 text-muted" />
          <span className="flex-1">{it.label}</span>
          {it.hint && <span className="text-xs text-subtle">{it.hint}</span>}
        </button>
        </Fragment>
      ))}
    </div>,
    document.body,
  );
}
