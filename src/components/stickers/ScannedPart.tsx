"use client";

import Link from "next/link";
import { useEffect, useOptimistic, useState, useTransition } from "react";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import type { CardPart } from "@/components/bom/types";
import { usePartSave } from "@/components/bom/usePartSave";
import { useSavedAhead } from "@/components/bom/useSavedAhead";
import { DrawingPreview } from "@/components/drawing/DrawingPreview";
import { SecondaryNotes } from "@/components/fab/SecondaryNotes";
import { useInventoryPopup } from "@/components/inventory/InventoryPopup";
import { SystemDrawerButton } from "@/components/map/SystemDrawerButton";
import { Icon } from "@/components/ui/Icon";
import { LocalTime } from "@/components/ui/LocalTime";
import { StatusPill } from "@/components/ui/StatusPill";
import { toast } from "@/components/ui/Toaster";
import { getMachine } from "@/config/machines";
import { fabCounts, isSentBackStatus } from "@/lib/fab";
import { planPartUpdate, type PartChanges } from "@/lib/parts/changes";
import { computeStatus, displayStatus, partStatusLabel } from "@/lib/status";
import type { QaFailNote } from "@/lib/qa/qa";
import type { FabNow } from "@/lib/stickers/fabNow";
import { failedQa, type Change, type Verdict } from "@/lib/stickers/state";
import type { Scanned } from "@/lib/stickers/stickers";
import { NextSteps } from "./NextSteps";

// A part's sticker, scanned (plan/part-stickers.md §1): first and full width whether to use the part,
// then what a member holding it asks next. Read on a phone at arm's length.

const BANDS: Record<Verdict["tone"], { title: string; className: string; icon: React.ReactNode }> = {
  right: { title: "Right version", className: "bg-emerald-600 text-white", icon: <path d="M5 12.5l4.5 4.5L19 7.5" /> },
  check: { title: "Right shape, but check", className: "bg-amber-400 text-[#111318]", icon: <path d="M12 6v8M12 18h.01" /> },
  old: { title: "Old version: don't use", className: "bg-red-600 text-white", icon: <path d="M6 6l12 12M18 6L6 18" /> },
  gone: { title: "Not used any more", className: "bg-red-600 text-white", icon: <path d="M6 6l12 12M18 6L6 18" /> },
  unknown: { title: "Can't tell, ask CAD", className: "bg-slate-600 text-white", icon: <path d="M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4M12 18h.01" /> },
};
const CHANGED: Record<Change["label"], string> = { Shape: "Its shape changed", Amount: "Amount", Name: "Name", Material: "Material", Drawing: "The drawing changed after release" };

// The pieces it's on failed QA (Harel, 2026-12-31): said before "right version", which would send them to
// the robot. Only while no QA passed the part since.
const FAILED: Record<"all" | "some", (typeof BANDS)["right"]> = {
  all: { ...BANDS.old, title: "Failed QA: don't use" },
  some: { ...BANDS.check, title: "Some failed QA: check this one" },
};

// The part as the next step's save leaves it, shown before the page comes back (as Shop Fab's cards do).
const show = (p: CardPart | null, changes: PartChanges): CardPart | null => p && ({ ...p, ...planPartUpdate(p, changes, "ui").set } as CardPart);

export function ScannedPart({ scanned, part: sent, robotId, me, fab, qaFail }: { scanned: Extract<Scanned, { kind: "part" }>; part: CardPart | null; robotId: string | null; me: string; fab: FabNow | null; qaFail: QaFailNote | null }) {
  const { made, verdict, bom } = scanned;
  const [saved, ahead] = useSavedAhead(sent, sent, show);
  const [part, addOptimistic] = useOptimistic(saved, show);
  const [, startTransition] = useTransition();
  const savePart = usePartSave();
  const save = (changes: PartChanges) =>
    startTransition(async () => {
      addOptimistic(changes);
      const r = await savePart([scanned.partId], changes, ahead(changes));
      if (r.error) toast(r.error, true);
    });
  const [drawing, setDrawing] = useState(false);
  const failed = failedQa(made, qaFail);
  const band = failed && verdict.tone !== "old" && verdict.tone !== "gone" ? FAILED[failed] : BANDS[verdict.tone];
  // A new sticker of pieces made again: what failed before is only told while the part still waits for it.
  const back = part && qaFail && (failed || isSentBackStatus(part)) ? { ...part, qaFail } : null;
  const name = made.name ?? scanned.name;
  const file = part?.files.find((f) => f.type === "drawing") ?? null;
  const counts = part ? fabCounts(part) : null;
  const machine = counts?.current?.machine ? getMachine(counts.current.machine)?.name : null;
  const cell = "flex items-center justify-between gap-3 px-4 py-3";
  return (
    <div className="mx-auto w-full max-w-lg space-y-4">
      {/* Out to the screen's edges on a phone. */}
      <section role="status" className={`-mx-4 -mt-4 px-4 py-5 sm:mx-0 sm:mt-0 sm:rounded-xl ${band.className}`}>
        <div className="flex items-center gap-3">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" className="h-10 w-10 shrink-0" aria-hidden>
            {band.icon}
          </svg>
          <h1 className="text-2xl leading-tight font-extrabold">{band.title}</h1>
        </div>
        {/* Two lines, not one sentence: in Hebrew the two halves would swap around the versions. */}
        <p className="mt-2 font-semibold tabular-nums">{made.versionLabel ? `Made to ${made.versionLabel}` : "Made to an unknown version"}</p>
        {verdict.now && verdict.now !== verdict.made && <p className="font-semibold tabular-nums">{`The part is now ${verdict.now}`}</p>}
        {verdict.changes.length > 0 && (
          <ul className="mt-1 text-sm">
            {verdict.changes.map((c) => (
              <li key={c.label}>
                <span>{CHANGED[c.label]}</span>
                {c.from !== undefined && <span translate="no" className="font-semibold tabular-nums">{` ${c.from} → ${c.to}`}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* How many failed, why, and the checker's photo. */}
      {back && <SecondaryNotes part={back} startOpen />}

      <section className="panel overflow-hidden">
        {part?.thumbUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- a short-lived R2 link, not optimisable
          <img src={part.thumbUrl} alt="" className="thumb-well h-44 w-full object-contain p-3" />
        )}
        <div className="px-4 py-3">
          <h2 dir="auto" translate="no" className="text-lg font-bold break-words text-fg">{name}</h2>
          {part && <p translate="no" className="text-sm text-muted">{[part.systemName, part.robotName].filter(Boolean).join(" · ")}</p>}
        </div>
        {part && counts && (
          <div className="divide-y divide-line border-t border-line text-sm">
            <div className={cell}>
              <span className="text-muted">Status</span>
              <span className="flex items-center gap-2">
                <SystemDrawerButton systemId={part.systemId} status={computeStatus(part)} />
                <StatusPill status={displayStatus(part)} label={partStatusLabel(part)} size="md" />
              </span>
            </div>
            <div className={cell}>
              <span className="text-muted">Made</span>
              <span className="font-semibold text-fg tabular-nums">
                {counts.made} / {made.quantity}
                {machine && <span className="font-normal text-muted">{` · ${machine}`}</span>}
              </span>
            </div>
            <div className={cell}>
              <span className="text-muted">Material</span>
              <span dir="auto" translate="no" className="min-w-0 truncate font-semibold text-fg">{made.material ?? "—"}</span>
            </div>
          </div>
        )}
      </section>

      {part && <NextSteps part={part} robotId={robotId} tone={verdict.tone} me={me} fab={fab} save={save} />}
      {part && (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn min-h-12 justify-center active:scale-[0.98]" onClick={async () => !(await openPartWindow(scanned.partId)) && toast("Couldn't open the part.", true)}>Open part</button>
          {part.hasDrawing || file ? (
            <button type="button" className="btn min-h-12 justify-center active:scale-[0.98]" onClick={() => setDrawing(true)}>
              <Icon name="drawing" className="h-4 w-4" />
              Drawing
            </button>
          ) : (
            <span className="flex min-h-12 items-center justify-center rounded-md border border-dashed border-line text-sm text-subtle">No drawing</span>
          )}
          {robotId && part.systemId && (
            <Link href={`/robots/${robotId}/systems/${part.systemId}#part-${part.id}`} className="btn col-span-2 min-h-11 justify-center active:scale-[0.98]">Go to its system</Link>
          )}
        </div>
      )}
      <p className="px-1 text-xs text-muted">
        {bom ? (
          <>
            <span>Checked against the last BOM update:</span> <span translate="no">{bom.label}</span>, <LocalTime at={bom.at} style="day" />
          </>
        ) : (
          "This part's system has no BOM version to check against."
        )}
      </p>
      {drawing && part && <DrawingPreview partId={part.id} systemId={part.systemId} title={name} hasDrawing={!!part.hasDrawing} file={file} onClose={() => setDrawing(false)} />}
    </div>
  );
}

// An item's sticker: its window opens over this page by itself.
export function ScannedItem({ itemId, name }: { itemId: string; name: string }) {
  const { openItem } = useInventoryPopup();
  useEffect(() => openItem(itemId), [openItem, itemId]);
  return (
    <div className="mx-auto w-full max-w-lg space-y-4 py-6 text-center">
      <h1 dir="auto" translate="no" className="text-2xl font-extrabold break-words text-fg">{name}</h1>
      <div className="flex justify-center gap-2">
        <button type="button" className="btn-primary min-h-11 active:scale-[0.98]" onClick={() => openItem(itemId)}>Open item</button>
        <Link href="/inventory" className="btn min-h-11 active:scale-[0.98]">Go to Inventory</Link>
      </div>
    </div>
  );
}

export function ScanProblem({ title, text, name }: { title: string; text: string; name?: string }) {
  return (
    <div className="mx-auto w-full max-w-lg space-y-4 py-6 text-center">
      <h1 className="text-2xl font-extrabold text-fg">{title}</h1>
      {name && <p dir="auto" translate="no" className="font-semibold text-fg">{name}</p>}
      <p className="text-muted">{text}</p>
      <Link href="/inventory" className="btn min-h-11 active:scale-[0.98]">Go to Inventory</Link>
    </div>
  );
}
