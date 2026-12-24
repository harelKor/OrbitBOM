"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

// A right-click / long-press menu's item.
export type MenuItem = { label: string; run: () => void };

// The app's right-click menu, as the 3D view has it (viewer/ContextMenu.tsx builds its items):
// at the pointer, kept inside the window, items in groups split by lines, a small title on top.
// Closes on any choice, a press outside, Esc, the wheel or a resize.
export function PopupMenu({ x, y, label, title, groups, onClose }: { x: number; y: number; label: string; title?: React.ReactNode; groups: MenuItem[][]; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  // Kept inside the window (a long press near an edge on a phone).
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    // offsetWidth / offsetHeight: the menu's real size; its pop-in animation starts it scaled
    // down, so a measured box came out short and a menu low on the screen was cut off.
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    setPos({ left: Math.max(8, Math.min(x, window.innerWidth - width - 12)), top: Math.max(8, Math.min(y, window.innerHeight - height - 12)) });
    // No item is focused on open (that drew the focus outline round the first item, Harel
    // 2026-11-11); the arrow keys start from the top.
  }, [x, y]);

  useEffect(() => {
    const outside = (e: PointerEvent) => !box.current?.contains(e.target as Node) && onClose();
    // Esc closes the menu only (the page's Esc, which drops the picks, waits for the next one).
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const items = [...(box.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        items[i < 0 ? (e.key === "ArrowDown" ? 0 : items.length - 1) : (i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
      }
    };
    // A wheel over the menu scrolls a long one; anywhere else it closes it.
    const wheel = (e: WheelEvent) => !box.current?.contains(e.target as Node) && onClose();
    const close = () => onClose();
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("wheel", wheel, { passive: true });
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("wheel", wheel);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [onClose]);

  return (
    <div
      ref={box}
      role="menu"
      aria-label={label}
      onContextMenu={(e) => e.preventDefault()}
      style={pos}
      className="fixed z-50 w-56 animate-pop max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-md border border-line bg-surface/95 py-1 text-sm shadow-lg backdrop-blur"
    >
      {title && <p className="truncate border-b border-line px-3 pt-1 pb-1.5 text-xs font-semibold text-muted">{title}</p>}
      {groups
        .filter((items) => items.length)
        .map((items, g) => (
          <div key={g} className={g ? "mt-1 border-t border-line pt-1" : undefined}>
            {items.map((item) => (
              <button
                key={item.label}
                role="menuitem"
                onClick={() => {
                  onClose();
                  item.run();
                }}
                className="press block w-full px-3 py-1.5 text-left text-fg-2 outline-none hover:bg-raised hover:text-fg focus-visible:bg-raised active:scale-[0.98] pointer-coarse:min-h-11"
              >
                {item.label}
              </button>
            ))}
          </div>
        ))}
    </div>
  );
}
