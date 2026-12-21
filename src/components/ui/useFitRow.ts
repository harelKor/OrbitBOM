"use client";

import { useEffect, useRef, useState } from "react";

// A toolbar that is always one line (Harel, 2026-12-21: "its always one line with the cards/list/
// table button"): its items (`data-fit="<key>"` wrappers, always rendered, empty when the item is
// off) show by priority, as many as fit beside the end group (`data-fit-end`, which always shows);
// the rest are hidden, and the page offers them elsewhere (the BOM's ⋯ menu). A wider screen shows
// more. Widths are kept from when each item last showed, so a hidden one comes back as soon as
// there's room for it. `attach` is the row's ref.
export function useFitRow(items: { key: string; prio: number }[]) {
  const [row, attach] = useState<HTMLDivElement | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const widths = useRef(new Map<string, number>());
  const order = useRef(items);
  const sig = items.map((i) => `${i.key}:${i.prio}`).join(",");

  useEffect(() => {
    order.current = items;
    if (!row) return;
    const fit = () => {
      for (const c of row.querySelectorAll<HTMLElement>("[data-fit]")) {
        if (c.offsetWidth > 0) widths.current.set(c.dataset.fit!, c.offsetWidth);
        // Emptied (the item is off): nothing to make room for.
        else if (!c.classList.contains("hidden")) widths.current.delete(c.dataset.fit!);
      }
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
      let used = row.querySelector<HTMLElement>("[data-fit-end]")?.offsetWidth ?? 0;
      const next = new Set<string>();
      for (const it of [...order.current].sort((a, b) => a.prio - b.prio)) {
        const w = widths.current.get(it.key);
        if (w === undefined) continue;
        if (used + gap + w <= row.clientWidth) used += gap + w;
        else next.add(it.key);
      }
      setHidden((cur) => (next.size === cur.size && [...next].every((k) => cur.has(k)) ? cur : next));
    };
    // The row or an item changed size (the window, a count, a filter's label, an item turning on
    // or off): fit again. Observing also fits once at the start.
    const watch = new ResizeObserver(fit);
    watch.observe(row);
    for (const c of row.querySelectorAll("[data-fit], [data-fit-end]")) watch.observe(c);
    return () => watch.disconnect();
  }, [row, sig]); // eslint-disable-line react-hooks/exhaustive-deps

  return { attach, hidden };
}
