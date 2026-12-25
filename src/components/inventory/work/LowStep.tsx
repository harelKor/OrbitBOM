"use client";

import Link from "next/link";
import { useState } from "react";
import { Chevron } from "@/components/ui/Chevron";
import { Nothing } from "@/components/ui/Steps";
import { orderHref } from "@/lib/inventory/season";
import { formatStock } from "@/lib/inventory/stock";
import type { LowItem } from "@/lib/inventory/work";
import type { InvCategory, Item } from "../types";
import { ItemFace } from "./ItemRow";

// Low: what the robots and the season still miss. One press sends an item to Orders.
export function LowStep({ low, categories, busy, work, onOrder }: { categories: InvCategory[]; low: { toOrder: LowItem[]; onOrder: LowItem[] }; busy: boolean; work: boolean; onOrder: (ids: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const robots = low.toOrder.filter((r) => r.robots);
  const season = low.toOrder.filter((r) => !r.robots);
  if (!low.toOrder.length && !low.onOrder.length) return <Nothing>Nothing is missing. The shelf has all the robots and the season need.</Nothing>;
  return (
    <div className="space-y-6">
      <Group title="The robots are missing" rows={robots} categories={categories} busy={busy} work={work} onOrder={onOrder} />
      <Group title="Under the season's count" rows={season} categories={categories} busy={busy} work={work} onOrder={onOrder} />
      {!low.toOrder.length && <Nothing>Everything missing is already on order.</Nothing>}
      {low.onOrder.length > 0 && (
        <section className="space-y-2">
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="press flex min-h-11 w-full items-center gap-2 text-left text-base font-bold text-fg-2">
            <Chevron open={open} small />
            Already on order
            <span className="font-mono text-muted tabular-nums">{low.onOrder.length}</span>
          </button>
          {open && (
            <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
              {low.onOrder.map((r) => (
                <li key={r.item.id} className="flex items-center gap-3 rounded-2xl border border-line-strong bg-surface p-3">
                  <ItemFace small item={r.item} categories={categories} line={<Has row={r} />} />
                  {r.item.openOrder && (
                    <Link href={orderHref(r.item.openOrder)} className="btn min-h-11">
                      {r.item.openOrder.status}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function Group({ title, rows, categories, busy, work, onOrder }: { categories: InvCategory[]; title: string; rows: LowItem[]; busy: boolean; work: boolean; onOrder: (ids: string[]) => void }) {
  if (!rows.length) return null;
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">
          {title} <span className="font-mono font-semibold text-muted tabular-nums">{rows.length}</span>
        </h2>
        {work && rows.length > 1 && (
          <button type="button" disabled={busy} onClick={() => onOrder(rows.map((r) => r.item.id))} className="btn min-h-11 px-4 text-base">
            Order all {rows.length}
          </button>
        )}
      </div>
      <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
        {rows.map((r) => (
          <li key={r.item.id} className="flex items-center gap-3 rounded-2xl border border-line-strong bg-surface p-3">
            <ItemFace item={r.item} categories={categories} line={<Has row={r} />} />
            {work && (
              <button type="button" disabled={busy} onClick={() => onOrder([r.item.id])} className="btn-primary min-h-11 px-4 text-base whitespace-nowrap">
                {`Order ${formatStock(r.order, r.item.sheet)}`}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Has({ row }: { row: LowItem }) {
  const i: Item = row.item;
  return (
    <>
      <span className="font-semibold text-rose-700 dark:text-rose-300">{`Has ${formatStock(i.inStock, i.sheet)}`}</span>
      {" · "}
      <span>{`needs ${formatStock(row.need, i.sheet)}`}</span>
      {row.order > 0 && row.missing > row.order && (
        <>
          {" · "}
          <span>{`${formatStock(row.missing - row.order, i.sheet)} coming`}</span>
        </>
      )}
    </>
  );
}
