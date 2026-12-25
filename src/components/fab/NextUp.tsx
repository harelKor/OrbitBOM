"use client";

import { useState, useTransition } from "react";
import { getMachine } from "@/config/machines";
import { startFabBatch } from "@/app/(app)/groups/actions";
import { ownerPartId, partTitle, type CardPart } from "@/components/bom/types";
import { ChangedDot, DrawingPreview, drawingButtonLabel, OutdatedDot } from "@/components/drawing/DrawingPreview";
import { useMode } from "@/components/shell/ModeContext";
import { pickableStatuses } from "@/components/shell/mode";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { IN_PROCESS_STATUS, fabBatchProblems } from "@/lib/fab";
import { safeAction } from "@/lib/safeAction";
import { BatchDate, GcodeRow } from "./BatchCard";
import { BATCH_PRIORITIES, type Batch } from "./fabModel";

const SHOWN = 6; // parts listed before "+N more"

// The big card over one machine's list (Harel, 2026-12-24): the first batch nobody has started, by
// batchOrder, with what is needed to start it. "I'm on it" makes the member its maker and sends its
// waiting parts In process. The change isn't drawn ahead of the save: the next batch takes this
// card's place, so a second tap in the same spot must not start that one too.
export function NextUp({ batch, waiting, onStarted }: { batch: Batch & { members: CardPart[] }; waiting: CardPart[]; onStarted: (ids: string[]) => void }) {
  const { mode } = useMode();
  const statuses = pickableStatuses(mode);
  const canStart = !statuses || statuses.includes(IN_PROCESS_STATUS);
  const [pending, startTransition] = useTransition();
  const [all, setAll] = useState(false);
  const priority = BATCH_PRIORITIES.find((p) => p.value === batch.priority);
  const materials = [...new Set(waiting.map((p) => p.material ?? ""))];
  const material = materials.length === 1 ? materials[0] || "No material" : "Mixed materials";
  const machine = batch.machine ? (getMachine(batch.machine)?.name ?? batch.machine) : null;
  const problems = fabBatchProblems(batch.machine, batch.members);
  const start = () =>
    startTransition(async () => {
      const r = await safeAction(() => startFabBatch(batch.id));
      toast(r.error ?? `You're on ${batch.name}`, !!r.error);
      // Starting it asks which sheet it takes, as any other way of starting does (BatchStockWindow).
      if (!r.error) onStarted(waiting.map((p) => p.id));
    });
  return (
    <section aria-label="Next up" className="space-y-3 rounded-2xl border-2 border-accent bg-surface p-4 shadow-lg sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold tracking-wide text-accent uppercase">Next up</span>
        {priority && (
          <span className="rounded-full px-2.5 py-0.5 text-xs font-bold text-white" style={{ backgroundColor: priority.color }} title="Priority">
            {priority.label}
          </span>
        )}
        {batch.madeBy && (
          <span translate="no" className="min-w-0 truncate rounded-full border border-line-strong px-2 py-0.5 text-xs font-semibold text-fg-2">
            {batch.madeBy}
          </span>
        )}
        <span className="ml-auto">
          <BatchDate at={batch.createdAt} />
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-60">
          <h2 translate="no" dir="auto" className="display text-3xl font-bold break-words sm:text-4xl">{batch.name}</h2>
          <p dir="auto" className="text-lg font-semibold text-fg-2">
            {material}
            {machine && ` · ${machine}`}
          </p>
          {problems.length > 0 && <p className="text-sm font-semibold text-red-600 dark:text-red-400">⚠ {problems.join(" · ")}</p>}
        </div>
        {canStart && (
          <button type="button" onClick={start} disabled={pending} className="btn-primary min-h-14 w-full justify-center px-8 text-xl font-bold active:scale-[0.98] sm:w-auto">
            {pending ? "Starting…" : "I'm on it"}
          </button>
        )}
      </div>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {(all ? waiting : waiting.slice(0, SHOWN)).map((p) => (
          <NextPart key={p.id} part={p} />
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <GcodeRow batch={batch} />
        {!all && waiting.length > SHOWN && (
          <button type="button" onClick={() => setAll(true)} className="press min-h-9 rounded-md px-2 text-sm font-semibold text-fg-2 tabular-nums hover:text-accent active:scale-[0.98]">
            {`+${waiting.length - SHOWN} more`}
          </button>
        )}
      </div>
    </section>
  );
}

// One part to make: picture, name, amount, and its drawing on a tap.
function NextPart({ part }: { part: CardPart }) {
  const [open, setOpen] = useState(false);
  const file = part.files.find((f) => f.type === "drawing") ?? null;
  const has = !!part.hasDrawing || !!file;
  const { label, title } = drawingButtonLabel(part);
  return (
    <li className="flex min-w-0 items-center gap-2 rounded-xl border border-line p-1.5">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white">
        {part.thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
          <img src={part.thumbUrl} alt="" loading="lazy" className="h-full w-full object-contain p-0.5" />
        ) : (
          <Icon name="box" className="h-4 w-4 text-slate-400" />
        )}
      </span>
      <span translate="no" dir="auto" className="min-w-0 flex-1 truncate text-sm font-medium" title={partTitle(part)}>{partTitle(part)}</span>
      <span className="shrink-0 font-mono text-sm font-bold tabular-nums">×{part.quantity}</span>
      {has ? (
        <button type="button" onClick={() => setOpen(true)} aria-label={label} title={title} className="btn relative min-h-9 shrink-0 gap-1 px-2.5 text-xs active:scale-[0.98]">
          <Icon name="drawing" className="h-4 w-4" />
          Drawing
          {part.drawingChanged ? <ChangedDot /> : part.drawingOutdated && <OutdatedDot />}
        </button>
      ) : (
        <span className="shrink-0 px-1 text-xs text-subtle">No drawing</span>
      )}
      {open && <DrawingPreview partId={ownerPartId(part)} systemId={part.systemId} title={partTitle(part)} hasDrawing={!!part.hasDrawing} file={file} onClose={() => setOpen(false)} />}
    </li>
  );
}
