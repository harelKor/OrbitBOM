"use client";

import { useState } from "react";
import { partTitle, type CardPart } from "@/components/bom/types";
import type { PartChanges } from "@/lib/parts/changes";
import { BatchLayoutDialog } from "@/components/fab/BatchLayoutDialog";
import { GcodeRow } from "@/components/fab/BatchCard";
import { ASK_LABEL } from "@/components/fab/BatchStockWindow";
import type { StockQuestion } from "@/lib/fab/stockPlan";
import { priorityColor, BATCH_PRIORITIES, type Batch } from "@/components/fab/fabModel";
import { downloadExport } from "@/components/bom/downloadExport";
import { useInventoryPopup } from "@/components/inventory/InventoryPopup";
import { useCan } from "@/components/shell/ModeContext";
import { Dialog } from "@/components/Dialog";
import { Icon } from "@/components/ui/Icon";
import { machineName } from "@/config/machines";
import type { FinishTo } from "@/lib/fab/finish";
import { partStatusLabel } from "@/lib/status";
import { PartJobRow } from "./PartJobRow";
import { Tag } from "./parts";
import { useWakeLock } from "./useWakeLock";
import { nextStop, placeOfPart, toolsFor, type Job } from "./workModel";

// One job, the whole screen on a phone: the material to fetch, the file for the machine, the parts
// with their drawings and counts, and one big button at the bottom that says what comes next.
export function JobPage({
  job,
  batch,
  gone,
  me,
  busy,
  onBack,
  count,
  save,
  onTake,
  question,
  onAsk,
  onStart,
  onFinish,
}: {
  job: Job | null; // null: this machine has finished with every part of the batch
  batch: Batch | null;
  gone: CardPart[]; // the batch's parts that moved on
  me: string;
  busy: boolean;
  onBack: () => void;
  count: (part: CardPart, n: number, delta: number) => void;
  save: (id: string, changes: PartChanges) => void;
  onTake: (partIds: string[]) => void;
  question?: StockQuestion; // what its sheet waits for, asked by itself and here when put off
  onAsk: (ask: Exclude<StockQuestion, null>) => void;
  onStart: (takeOver: boolean) => void;
  onFinish: (to: FinishTo) => void;
}) {
  useWakeLock();
  const work = useCan("work");
  const { openItem } = useInventoryPopup();
  const [layout, setLayout] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set()); // left out of a job being taken
  const machine = job?.machine ?? batch?.machine ?? "";
  const material = job?.material ?? gone.find((p) => p.material)?.material ?? null;
  const item = job?.parts.find((x) => x.part.inventoryItemId)?.part.inventoryItemId;
  const priority = batch && BATCH_PRIORITIES.find((p) => p.value === batch.priority);
  const maker = batch?.madeBy ?? null;
  const free = !!job && !job.batch;
  const others = !!job?.maker && !job.mine;
  const waiting = !!job?.parts.some((x) => x.at.state === "todo");
  // Yours and started: pieces are counted. A job nobody started, or someone else's, is read first.
  const counting = !!job?.batch && !waiting && !others;
  const tools = job?.batch ? toolsFor(job) : [];
  const take = job?.parts.filter((x) => !skipped.has(x.part.id)) ?? [];
  const left = job ? job.full - job.made : 0;
  const toQa = job?.parts.filter((x) => !nextStop(x) || nextStop(x)!.qa).length ?? 0;

  return (
    <section aria-label="Job" data-job="" className="min-w-0 space-y-4 max-lg:-mt-2">
      <button type="button" onClick={onBack} className="press -ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-lg pr-3 text-base font-semibold text-accent dark:text-fg">
        <Icon name="chevron" className="h-5 w-5 rotate-180" />
        All jobs
      </button>

      <header className="!mt-1 space-y-1.5">
        <p className="text-base font-bold text-muted">{machineName(machine)}</p>
        <h2 className="text-2xl leading-tight font-bold break-words text-fg" translate={material ? "no" : undefined}>
          {material ?? "No material"}
        </h2>
        <div className="flex flex-wrap items-center gap-1.5">
          {maker === me ? <Tag tone="mine">Your job</Tag> : maker ? <Tag data>{maker}</Tag> : <Tag>Nobody has it yet</Tag>}
          {priority && (
            <span className="rounded-full px-2 py-0.5 text-xs font-bold text-white" style={{ backgroundColor: priorityColor(batch.priority) }}>
              {`${priority.label} priority`}
            </span>
          )}
        </div>
      </header>

      {(item || question || (batch && tools.length > 0)) && (
        // What to fetch before starting: the stock, and the machine's file.
        <div className="flex flex-wrap items-center gap-2">
          {item && (
            <button type="button" onClick={() => openItem(item)} className={TOOL}>
              <Icon name="map" className="h-5 w-5" />
              Find the material
            </button>
          )}
          {question && work && (
            <button type="button" className={TOOL} onClick={() => onAsk(question)}>
              <Icon name="layers" className="h-5 w-5" />
              {ASK_LABEL[question]}
            </button>
          )}
          {batch && tools.includes("dxf") && (
            <button type="button" className={TOOL} onClick={() => void downloadExport(`/api/groups/${batch.id}/dxf`)} title="All flat DXFs in one zip, named with each part's quantity">
              <Icon name="download" className="h-5 w-5" />
              DXF files
            </button>
          )}
          {batch && tools.includes("gcode") && <GcodeRow batch={batch} />}
          {batch && tools.includes("layout") && (
            <button type="button" className={TOOL} onClick={() => setLayout(true)}>
              <Icon name="layers" className="h-5 w-5" />
              Auto Layout
            </button>
          )}
        </div>
      )}

      {job ? (
        <ul className="space-y-3">
          {job.parts.map(({ part, at }) => (
            <PartJobRow
              key={part.id}
              part={part}
              machine={job.machine}
              made={at.made}
              full={at.full}
              counting={counting && at.state !== "todo"}
              {...(free && job.parts.length > 1 && work
                ? {
                    picked: !skipped.has(part.id),
                    onPick: () =>
                      setSkipped((s) => {
                        const next = new Set(s);
                        if (!next.delete(part.id)) next.add(part.id);
                        return next;
                      }),
                  }
                : {})}
              count={(d) => count(part, at.n, d)}
              save={(changes) => save(part.id, changes)}
              me={me}
            />
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl border border-emerald-600/60 bg-emerald-500/10 p-4 text-base font-semibold text-fg">{`${machineName(machine)} is done with this job.`}</p>
      )}

      {gone.length > 0 && (
        <div>
          <h3 className="mb-1.5 text-sm font-bold text-muted">Done here</h3>
          <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
            {gone.map((p) => (
              <li key={p.id} className="flex items-center gap-2 px-3 py-2.5 text-sm">
                <span aria-hidden className="font-bold text-emerald-700 dark:text-emerald-300">
                  ✓
                </span>
                <span translate="no" dir="auto" className="min-w-0 flex-1 truncate font-semibold">
                  {partTitle(p)}
                </span>
                <span className="shrink-0 text-muted">{whereNow(p)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {job && work && (
        <div className="sticky bottom-0 z-20 -mx-4 border-t border-line bg-ink/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur md:mx-0 md:rounded-2xl md:border md:px-3">
          {free ? (
            <button type="button" className={BIG} disabled={busy || !take.length} onClick={() => onTake(take.map((x) => x.part.id))}>
              {take.length === 1 ? "Take this part" : `Take ${take.length} parts`}
            </button>
          ) : others ? (
            <button type="button" className={BIG_QUIET} disabled={busy} onClick={() => onStart(true)}>
              Take over this job
            </button>
          ) : waiting ? (
            <button type="button" className={BIG} disabled={busy} onClick={() => onStart(false)}>
              Start
            </button>
          ) : (
            <button type="button" className={left ? BIG_QUIET : BIG} disabled={busy} onClick={() => setFinishing(true)}>
              {left ? `Finish · ${left} not counted` : "Finish"}
            </button>
          )}
        </div>
      )}

      {layout && batch && <BatchLayoutDialog groupId={batch.id} name={[machineName(machine), material].filter(Boolean).join(" · ")} machine={machine} open onClose={() => setLayout(false)} />}
      {finishing && job && (
        <Dialog open onClose={() => setFinishing(false)} title={`Finish at ${machineName(machine)}`} sheet>
          <div className="space-y-3">
            {left > 0 && <p className="rounded-lg border border-orange-500/70 bg-orange-500/10 px-3 py-2 text-sm font-semibold">{left === 1 ? "1 piece isn't counted yet. Finish counts it as made." : `${left} pieces aren't counted yet. Finish counts them as made.`}</p>}
            <p className="text-base">Do the parts still need cleaning up, like deburring?</p>
            <button
              type="button"
              className={BIG}
              onClick={() => {
                setFinishing(false);
                onFinish("next");
              }}
            >
              {toQa === job.parts.length ? "No, they're ready for QA" : "No, move them on"}
            </button>
            <button
              type="button"
              className={BIG_QUIET}
              onClick={() => {
                setFinishing(false);
                onFinish("post");
              }}
            >
              Yes, to Post Process
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

// Where a part went after this machine, in the shop's words.
function whereNow(p: CardPart): string {
  const at = placeOfPart(p);
  return at?.state === "todo" ? `${machineName(at.machine)} is next` : partStatusLabel(p);
}

const TOOL = "btn min-h-12 rounded-xl px-4 text-base font-semibold";
const BIG = "press flex min-h-14 w-full items-center justify-center rounded-2xl bg-accent px-4 text-lg font-bold text-white hover:bg-accent-hover active:scale-[0.98] disabled:opacity-50";
const BIG_QUIET = "press flex min-h-14 w-full items-center justify-center rounded-2xl border-2 border-line-strong bg-surface px-4 text-lg font-bold text-fg active:scale-[0.98] disabled:opacity-50";
