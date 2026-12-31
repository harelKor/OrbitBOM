"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { updatePart } from "@/app/(app)/parts-actions";
import { undoQaApproval } from "@/app/(app)/qa-undo-actions";
import { Dialog } from "@/components/Dialog";
import { BomProvider, type InventoryName } from "@/components/bom/BomContext";
import { PartCard } from "@/components/bom/PartCard";
import type { CardPart } from "@/components/bom/types";
import { Icon } from "@/components/ui/Icon";
import type { PartChanges } from "@/lib/parts/changes";
import { Notice } from "@/components/ui/Notice";
import { safeAction } from "@/lib/safeAction";
import { qaNext } from "@/lib/status";
import { nextToCheck, QaGrid } from "./QaGrid";
import { QaChecklist } from "./QaChecklist";

export type QaSystem = { id: string; name: string; count: number };

// The robot dashboard's Ready for QA box. A click opens the systems that have parts to QA; a
// system opens a second window over it with that system's parts, each with the big check that
// moves it to In Stock, and a button to the system's page (Harel, 2026-11-07). `glow`: CAD Team,
// while parts wait. On a PC its text sizes to the box (container units), so a short box
// (a small or zoomed screen) never cuts the number off.
export function QaBox({
  robotId,
  systems,
  parts,
  inventory,
  isAdmin,
  glow = false,
}: {
  robotId: string;
  systems: QaSystem[];
  parts: CardPart[]; // the robot's parts in Ready for QA
  inventory: InventoryName[];
  isAdmin: boolean;
  glow?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // The system picked, kept as it was so its window stays open once all its parts are checked off.
  const [system, setSystem] = useState<QaSystem | null>(null);
  const systemId = system?.id ?? null;
  // Parts checked off while the window is open, as they were when checked, with the approval's
  // history batch: they stay, struck through, after the page's data drops them, so a second click
  // can undo exactly that approval.
  const [checked, setChecked] = useState<Map<string, { part: CardPart; batchId: string }>>(() => new Map());
  // The part whose QA checklist is open (Harel, 2026-12-17): the big check opens it; a second tap
  // on a part approved this visit still undoes the approval.
  const [checking, setChecking] = useState<CardPart | null>(null);
  const approved = (part: CardPart, batchId: string) => setChecked((c) => new Map(c).set(part.id, { part, batchId }));
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const total = systems.reduce((n, s) => n + s.count, 0);
  const own = parts.filter((p) => p.systemId === systemId && !checked.has(p.id));
  const shown = [...own, ...[...checked.values()].map((c) => c.part).filter((p) => p.systemId === systemId)];

  const save = (id: string, changes: PartChanges, onFail?: () => void) => {
    setError(null);
    startTransition(async () => {
      const r = await safeAction(() => updatePart(id, changes));
      if (r.error) {
        setError(r.error);
        onFail?.();
      }
    });
  };
  // A second tap on a part approved here: its approval's own batch goes back (the part is as the QA
  // found it). A failed undo (or an offline tap) ticks it again, so the tick never lies.
  const undo = (part: CardPart) => {
    const was = checked.get(part.id);
    if (!was) return;
    setChecked((c) => {
      const next = new Map(c);
      next.delete(part.id);
      return next;
    });
    setError(null);
    startTransition(async () => {
      const r = await safeAction(() => undoQaApproval(was.batchId));
      if (r.error) {
        setError(r.error);
        setChecked((c) => new Map(c).set(part.id, was));
      }
    });
  };
  const closeSystem = () => {
    setSystem(null);
    setChecked(new Map());
    setError(null);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-arrival={glow ? "" : undefined}
        className="card-interactive group flex min-h-32 flex-col justify-between gap-2 overflow-hidden p-4 text-left active:scale-[0.98] sm:p-5 @5xl/dash:[container-type:size]"
      >
        <span className="min-w-0">
          <span className="block text-xl leading-tight font-bold text-fg sm:text-2xl @5xl/dash:text-[min(1.5rem,11.5cqw,11cqh)]">Ready QA</span>
          {total > 0 && (
            <span className="mt-1 block truncate text-base text-subtle tabular-nums @5xl/dash:text-[min(1rem,8cqh)]">
              in {systems.length} {systems.length === 1 ? "system" : "systems"}
            </span>
          )}
        </span>
        <span className="display font-mono text-7xl leading-none text-accent tabular-nums sm:text-8xl @5xl/dash:text-[min(6rem,36cqh,40cqw)]">{total}</span>
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Ready QA" wide>
        {systems.length === 0 ? (
          <p className="text-sm text-muted">No parts are waiting for QA.</p>
        ) : (
          <ul className="space-y-2">
            {systems.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => setSystem(s)} className="card-interactive group flex w-full items-center gap-3 px-4 py-3 text-left active:scale-[0.98]">
                  <span translate="no" dir="auto" className="min-w-0 flex-1 truncate font-semibold">{s.name}</span>
                  <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 font-mono text-sm font-bold text-warn tabular-nums">{s.count}</span>
                  <Icon name="arrow" className="h-4 w-4 text-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-fg" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Dialog>
      <Dialog
        open={!!system}
        onClose={closeSystem}
        title={system ? `Ready QA · ${system.name}` : "Ready QA"}
        wide
        actions={
          system && (
            <Link
              href={`/robots/${robotId}/systems/${system.id}`}
              onClick={() => {
                closeSystem();
                setOpen(false);
              }}
              className="btn-primary inline-flex items-center gap-1.5"
            >
              System page
              <Icon name="arrow" className="h-4 w-4" />
            </Link>
          )
        }
      >
        {error && <Notice tone="error" className="mb-3">Couldn&apos;t save: {error}</Notice>}
        {shown.length === 0 ? (
          <p className="text-sm text-muted">No parts in this system are waiting for QA.</p>
        ) : (
          <>
            <p className="mb-3 text-sm text-subtle">Tap a part&apos;s check to open its QA checklist: every line passed approves it (In Stock, or on to its next process).</p>
            <BomProvider value={{ inventory, isAdmin, robotId }}>
              <QaGrid parts={shown} card={(p) => <PartCard key={p.id} part={p} save={(changes) => save(p.id, changes)} checked={checked.has(p.id)} onCheck={() => (checked.has(p.id) ? undo(p) : setChecking(p))} checkTo={qaNext(p)} />} />
            </BomProvider>
          </>
        )}
      </Dialog>
      {checking && (
        <QaChecklist
          key={checking.id}
          part={checking}
          checkTo={qaNext(checking)}
          onClose={() => setChecking(null)}
          onDone={(outcome, batchId) => {
            // Approved: the next part of this system waiting for QA opens (Harel, 2026-12-27).
            if (outcome === "approved" && batchId) approved(checking, batchId);
            setChecking(outcome === "approved" ? nextToCheck(own, checking.id) : null);
          }}
        />
      )}
    </>
  );
}
