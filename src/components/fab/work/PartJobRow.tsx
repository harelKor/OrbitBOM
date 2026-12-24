"use client";

import { useState } from "react";
import { partIds, ownerPartId, partTitle, type CardPart } from "@/components/bom/types";
import { usePartDetails } from "@/components/bom/PartDetailsHost";
import type { SaveFn } from "@/components/bom/fields";
import { DrawingPreview } from "@/components/drawing/DrawingPreview";
import { useCan } from "@/components/shell/ModeContext";
import { CheckIcon } from "@/components/ui/CheckBadge";
import { Icon } from "@/components/ui/Icon";
import { FabChangedTag } from "@/components/versions/FabChanged";
import { MadeCountWindow } from "@/components/fab/MadeCount";
import { SecondaryNotes } from "@/components/fab/SecondaryNotes";
import { machineName } from "@/config/machines";
import { computeStatus } from "@/lib/status";
import { ProblemWindow, Tag, Thumbs } from "./parts";
import { needsDrawing } from "./workModel";


// One part in an open job: its picture and name, its drawing one tap away, and how many are made,
// with buttons big enough for a dirty finger. `count` steps the count by any amount.
export function PartJobRow({
  part,
  machine,
  made,
  full,
  counting,
  picked,
  onPick,
  count,
  save,
  me,
}: {
  part: CardPart;
  machine: string;
  made: number;
  full: number;
  counting: boolean; // the job is started: pieces can be counted
  picked?: boolean; // a job nobody has yet: whether this part is taken with it
  onPick?: () => void;
  count: (delta: number) => void;
  save: SaveFn;
  me: string;
}) {
  const work = useCan("work");
  const [drawing, setDrawing] = useState(false);
  const [typing, setTyping] = useState(false);
  const [problem, setProblem] = useState(false);
  const showDetails = usePartDetails(part, save);
  const title = partTitle(part);
  const file = part.files.find((f) => f.type === "drawing");
  const hasDrawing = !!part.hasDrawing || !!file;
  const done = made >= full;
  return (
    <li id={`part-${part.id}`} data-part={partIds(part)} className={`scroll-mt-24 rounded-2xl border bg-surface p-3 ${done && counting ? "border-emerald-500/70 bg-emerald-500/5" : "border-line-strong"} ${picked === false ? "opacity-55" : ""}`}>
      <div className="flex items-start gap-3">
        <button type="button" onClick={showDetails} aria-label={`About ${title}`} className="press active:scale-[0.98]">
          <Thumbs parts={[part]} className="h-20 w-20" />
        </button>
        <div className="min-w-0 flex-1 space-y-1">
          <button type="button" onClick={showDetails} translate="no" dir="auto" className="block w-full text-left text-base leading-snug font-bold break-words text-fg">
            {title}
          </button>
          <p translate="no" className="text-sm text-muted">
            {part.systemName}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {computeStatus(part) === "Reproduction" && <Tag tone="red">Make again</Tag>}
            <FabChangedTag part={part} size="sm" />
          </div>
        </div>
        {onPick && (
          <button type="button" onClick={onPick} aria-pressed={picked} aria-label={picked ? `Leave ${title} out` : `Take ${title}`} className={`press flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 ${picked ? "border-accent bg-accent text-white" : "border-line-strong bg-surface text-transparent"}`}>
            <CheckIcon className="h-6 w-6" />
          </button>
        )}
      </div>
      {part.note?.trim() && (
        <p dir="auto" translate="no" className="mt-2 rounded-lg border border-amber-500/50 bg-amber-300/20 px-2.5 py-1.5 text-sm font-medium whitespace-pre-line text-fg">
          {part.note.trim()}
        </p>
      )}
      <SecondaryNotes part={part} className="mt-2" />
      <div className="mt-3 flex items-center gap-2">
        {hasDrawing ? (
          <button type="button" onClick={() => setDrawing(true)} className="press flex h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border border-accent bg-accent/10 px-3 text-base font-bold text-accent active:scale-[0.98] dark:text-fg">
            <Icon name="drawing" className="h-5 w-5 shrink-0" />
            Drawing
          </button>
        ) : (
          <span className={`flex h-12 min-w-0 flex-1 items-center justify-center rounded-xl border border-dashed px-2 text-center text-sm font-semibold ${needsDrawing(machine) ? "border-orange-500/70 text-orange-700 dark:text-orange-300" : "border-line-strong text-subtle"}`}>No drawing</span>
        )}
        {counting && work ? (
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={() => count(-1)} disabled={made <= 0} aria-label={`One less ${title}`} className={`${STEP} ${QUIET}`}>
              −
            </button>
            <button type="button" onClick={() => setTyping(true)} disabled={done} aria-label="Type how many are made" className="press h-12 min-w-14 rounded-xl px-1 font-mono text-lg font-bold text-fg tabular-nums">
              {done ? <span className="text-emerald-700 dark:text-emerald-300">{`${made}/${full}`}</span> : `${made}/${full}`}
            </button>
            <button type="button" onClick={() => count(1)} disabled={done} aria-label={`One more ${title}`} className={`${STEP} ${done ? QUIET : "border-accent bg-accent text-white"}`}>
              +
            </button>
          </div>
        ) : (
          <span className="shrink-0 px-2 font-mono text-lg font-bold text-fg tabular-nums">{made ? `${made}/${full}` : `×${full}`}</span>
        )}
      </div>
      {work && counting && (
        <button type="button" onClick={() => setProblem(true)} className="press mt-1 -mb-1 inline-flex min-h-10 items-center text-sm font-semibold text-muted underline-offset-2 hover:underline">
          Report a problem
        </button>
      )}
      {drawing && <DrawingPreview partId={ownerPartId(part)} systemId={part.systemId} title={title} hasDrawing={!!part.hasDrawing} file={file ?? null} onClose={() => setDrawing(false)} />}
      {typing && <MadeCountWindow made={made} full={full} machine={machineName(machine)} title={title} onSave={(n) => count(n - made)} onClose={() => setTyping(false)} />}
      {problem && <ProblemWindow part={part} me={me} onSave={(note) => save({ note })} onClose={() => setProblem(false)} />}
    </li>
  );
}

const STEP = "press flex h-12 w-12 items-center justify-center rounded-xl border text-2xl leading-none font-bold active:scale-[0.96] disabled:opacity-40";
const QUIET = "border-line-strong bg-surface text-fg-2";
