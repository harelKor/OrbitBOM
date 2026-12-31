"use client";

import { statusText } from "@/config/statuses";
import { useState } from "react";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { Chevron } from "@/components/ui/Chevron";
import { Icon } from "@/components/ui/Icon";
import type { ItemUsage, UsagePart } from "@/lib/inventory/usage";

// The robot parts linked to an item, in two boxes meant to be noticed (Harel, 2026-12-28): "Needed by",
// the ones still waiting for it, and "Currently in", the ones already In Stock, which hold theirs. Parts
// from several robots sit under a fold per robot, and a robot's parts from several systems under a fold
// per system; one robot with several systems shows the system folds only, and one system lists the parts
// as they are. A click on a part opens its details window on top of this page.
export function NeededBy({ usage, sheet }: { usage: ItemUsage; sheet: boolean }) {
  const needed = usage.parts.filter((p) => !p.inStock);
  const held = usage.parts.filter((p) => p.inStock);
  return (
    <div className="space-y-2.5">
      {needed.length > 0 && <Box title="Needed by" icon="list" tone="border-accent/50 bg-accent/10" parts={needed} usage={usage} sheet={sheet} />}
      {held.length > 0 && <Box title="Currently in" icon="check" tone="border-emerald-500/50 bg-emerald-500/10" parts={held} usage={usage} sheet={sheet} />}
    </div>
  );
}

function Box({ title, icon, tone, parts: ps, usage, sheet }: { title: string; icon: "list" | "check"; tone: string; parts: UsagePart[]; usage: ItemUsage; sheet: boolean }) {
  const [open, setOpen] = useState(true);
  const robots = groupBy(ps, (p) => p.robotId);
  const systems = new Set(ps.map(systemKey)).size;
  const only = ps[0];
  return (
    <section className={`rounded-xl border-2 ${tone}`}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left active:scale-[0.98]">
        <Icon name={icon} className="h-5 w-5 shrink-0" />
        <span className="shrink-0 text-base font-bold text-fg">{title}</span>
        <span className="shrink-0 rounded-full bg-surface px-2 font-mono text-sm font-bold tabular-nums">{ps.length}</span>
        {robots.length === 1 && only && (
          <span translate="no" dir="auto" className="min-w-0 flex-1 truncate text-right text-sm text-muted">{systems === 1 ? trail(only) : only.robotName}</span>
        )}
        <span className="ml-auto"><Chevron open={open} small /></span>
      </button>
      {open && (
        <div className="mx-2 mb-2 max-h-72 overflow-y-auto rounded-lg border border-line bg-surface text-sm">
          {robots.length > 1 ? (
            robots.map(([, rp]) => (
              <Fold key={rp[0].robotId || "general"} title={rp[0].robotName} count={rp.length}>
                <Systems parts={rp} usage={usage} sheet={sheet} />
              </Fold>
            ))
          ) : (
            <Systems parts={ps} usage={usage} sheet={sheet} />
          )}
        </div>
      )}
    </section>
  );
}

function Systems({ parts, usage, sheet }: { parts: UsagePart[]; usage: ItemUsage; sheet: boolean }) {
  const bySystem = groupBy(parts, systemKey);
  if (bySystem.length === 1) return <Rows parts={parts} usage={usage} sheet={sheet} />;
  return bySystem.map(([key, sp]) => (
    <Fold key={key} title={sp[0].systemName || "COTS"} count={sp.length} nested>
      <Rows parts={sp} usage={usage} sheet={sheet} />
    </Fold>
  ));
}

function Fold({ title, count, nested = false, children }: { title: string; count: number; nested?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-line last:border-b-0">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className={`flex w-full items-center gap-1 py-1.5 pr-2 text-left pointer-coarse:min-h-10 font-semibold hover:bg-raised ${nested ? "pl-4 text-xs" : "pl-1"}`}
      >
        <Chevron open={open} small />
        <span translate="no" dir="auto" className="min-w-0 flex-1 truncate">{title}</span>
        <span className="shrink-0 font-mono text-xs text-muted tabular-nums">{count}</span>
      </button>
      {open && <div className={nested ? "pl-4" : "pl-2"}>{children}</div>}
    </div>
  );
}

function Rows({ parts, usage, sheet }: { parts: UsagePart[]; usage: ItemUsage; sheet: boolean }) {
  const [opening, setOpening] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const show = async (partId: string) => {
    setOpening(partId);
    setFailed(null);
    const ok = await openPartWindow(partId);
    setOpening(null);
    if (!ok) setFailed(partId);
  };
  return (
    <ul className="divide-y divide-line">
      {parts.map((p) => {
        const covered = usage.coveredOf.get(p.partId) ?? 0;
        return (
          <li key={p.partId}>
            <button
              type="button"
              onClick={() => show(p.partId)}
              disabled={opening === p.partId}
              className="flex w-full items-center gap-2 px-2 py-1.5 text-left pointer-coarse:min-h-10 hover:bg-raised active:scale-[0.98] disabled:opacity-60"
            >
              <span translate="no" dir="auto" className="min-w-0 flex-1 truncate">{p.partName}</span>
              {failed === p.partId && <span className="shrink-0 text-xs text-warn">Not found</span>}
              {p.status && <span className="shrink-0 text-xs text-subtle">{statusText(p.status)}</span>}
              {!!p.taken && !p.inStock && <span className="shrink-0 text-xs font-semibold text-teal-700 tabular-nums dark:text-teal-300">{`${p.taken}/${p.quantity} taken`}</span>}
              {sheet || p.inStock ? (
                <span className="shrink-0 font-mono text-xs tabular-nums">×{p.quantity}</span>
              ) : (
                <span className={`shrink-0 font-mono text-xs font-semibold tabular-nums ${covered < p.quantity ? "text-warn" : "text-ok"}`}>
                  {covered}/{p.quantity}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const systemKey = (p: UsagePart) => `${p.robotId}:${p.systemId ?? ""}`;
const trail = (p: UsagePart) => [p.robotName, p.systemName].filter(Boolean).join(" › ");

function groupBy<T>(list: T[], key: (t: T) => string): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const t of list) m.set(key(t), [...(m.get(key(t)) ?? []), t]);
  return [...m];
}
