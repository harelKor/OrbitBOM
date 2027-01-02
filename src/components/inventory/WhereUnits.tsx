"use client";

// Where an item's units are when the shelf has none, and the nearest sizes on the shelf when they're
// nowhere (Harel, 2026-12-31). Rules: lib/inventory/whereUnits.ts. Each label is its own text, so
// Hebrew mode finds it; names are team data.

import { onShelf, whereUnits, type WhereLine } from "@/lib/inventory/whereUnits";
import { OutButton } from "./OutButton";
import type { Item } from "./types";

const LABEL: Record<Exclude<WhereLine["kind"], "system">, string> = {
  lent: "Lent to other teams",
  arrived: "Arrived, not unpacked yet",
  route: "In Route",
  order: "On order",
  borrowed: "Borrowed, to give back",
};

export type Near = { id: string; name: string; inStock: number };

export function WhereUnits({ item, nearest, onOpen, className = "" }: { item: Item; nearest?: Near[]; onOpen?: (id: string) => void; className?: string }) {
  if (onShelf(item) > 0) return null;
  const lines = whereUnits(item);
  const near = lines.length ? [] : (nearest ?? []);
  const coming = !!item.openOrder || lines.some((l) => l.kind === "order" || l.kind === "route" || l.kind === "arrived");
  return (
    <div className={`space-y-1 text-sm ${className}`}>
      {lines.length > 0 ? (
        <>
          <p className="font-semibold text-fg-2">{"None on the shelf. Where they are:"}</p>
          <ul className="space-y-0.5">
            {lines.map((l, i) => (
              <li key={i} className="flex items-baseline justify-between gap-3">
                {l.kind === "system" ? (
                  <span className="min-w-0 truncate text-muted">
                    <span>{"With "}</span>
                    <bdi translate="no">{l.name}</bdi>
                  </span>
                ) : (
                  <span className="min-w-0 truncate text-muted">{LABEL[l.kind]}</span>
                )}
                <span className="shrink-0 font-mono font-semibold text-fg tabular-nums">{l.n}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="font-semibold text-bad">{"None anywhere: not with a system, lent or on order."}</p>
      )}
      {!coming && !item.station && <OutButton itemId={item.id} left={0} />}
      {near.length > 0 && (
        <div className="space-y-1 pt-1">
          <p className="text-muted">{"Nearest sizes on the shelf:"}</p>
          <div className="flex flex-wrap gap-1.5">
            {near.map((o) => (
              <button key={o.id} type="button" className="btn min-h-9 max-w-full gap-1.5 px-2.5 text-left active:scale-[0.98] pointer-coarse:min-h-11" onClick={() => onOpen?.(o.id)} disabled={!onOpen}>
                <span dir="auto" translate="no" className="min-w-0 truncate">{o.name}</span>
                <span className="shrink-0 font-mono text-xs text-muted tabular-nums">{o.inStock}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
