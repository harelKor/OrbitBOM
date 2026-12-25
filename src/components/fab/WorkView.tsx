"use client";

import { useState, useTransition } from "react";
import { getMachine } from "@/config/machines";
import { startFabBatch, takeFabParts, updateGroup } from "@/app/(app)/groups/actions";
import { partTitle, type CardPart } from "@/components/bom/types";
import { heldForQa } from "@/components/bom/heldForQa";
import { wouldGoToQa } from "@/components/bom/MoveToQa";
import { useMode } from "@/components/shell/ModeContext";
import { pickableStatuses } from "@/components/shell/mode";
import { Chevron } from "@/components/ui/Chevron";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { FINISHED_STATUS, IN_PROCESS_STATUS, READY_STATUS, fabBatchProblems } from "@/lib/fab";
import type { StockQuestion } from "@/lib/fab/stockPlan";
import type { PartChanges } from "@/lib/parts/changes";
import { safeAction } from "@/lib/safeAction";
import { BatchDownloadMenu, GcodeRow } from "./BatchCard";
import { BatchLayoutDialog } from "./BatchLayoutDialog";
import { ASK_LABEL, type StockAsk } from "./BatchStockWindow";
import { BATCH_PRIORITIES, atProcess, isPostProcessing } from "./fabModel";
import { MachineBox } from "./MachineFilters";
import { TO_POST, TO_QA } from "./MadeWindow";
import { allMade, cantTake, nothingMade, planWork, type Work } from "./workModel";

type Save = (ids: string[], changes: PartChanges, moves?: boolean) => void;
type Shared = {
  robotId: string;
  me: string;
  row: (p: CardPart, material: boolean, asks: boolean) => React.ReactNode;
  arrived: (p: CardPart) => boolean;
  questionOf: (batchId: string) => StockQuestion;
  onAskSheet: (batchId: string, ask: StockAsk) => void;
  save: Save;
  onMoved: (ids: string[]) => void; // after "I'm on it": the sheet's question follows
  onAskQa: (ids: string[]) => void;
};

const machineLabel = (id: string) => getMachine(id)?.name ?? id;

// Shop Fab for whoever makes the parts (Harel, 2026-12-25: "simple and quick"): what you're on, what
// is for you, then your machines; the others are boxes below. Each card has one big button for its
// next step, and its parts keep every control they have in Plan.
export function WorkView({ jobs, machines, picked, ...shared }: Shared & { jobs: Work[]; machines: string[]; picked?: string }) {
  const { me, robotId } = shared;
  const plan = planWork(jobs, { me, machines, picked });
  const base = `/robots/${robotId}/fab`;
  const cards = (list: Work[], where = false) => (
    <div className="grid items-start gap-3 xl:grid-cols-2">
      {list.map((w) => (
        <WorkCard key={w.key} work={w} where={where} {...shared} />
      ))}
    </div>
  );
  return (
    <div className="space-y-6">
      {plan.making.length > 0 && (
        <WorkSection title="You're making" count={plan.making.length}>
          {cards(plan.making, true)}
        </WorkSection>
      )}
      {plan.forMe.length > 0 && (
        <WorkSection title="For you" count={plan.forMe.length}>
          {cards(plan.forMe, true)}
        </WorkSection>
      )}
      {plan.sections.map((s) => (
        <WorkSection key={s.machine} title={machineLabel(s.machine)} count={s.work.length}>
          {s.work.length ? cards(s.work) : <p className="text-sm text-subtle">Nothing is waiting here.</p>}
        </WorkSection>
      ))}
      {!machines.length && !picked && (
        <p className="text-sm text-fg-2">{plan.others.length ? "Pick a machine to see its parts. An admin can set your machines on the Members page, and they'll open here first." : "No parts are waiting to be made."}</p>
      )}
      {(plan.others.length > 0 || (picked && machines.length > 0)) && (
        <section className="space-y-3">
          <h2 className="display text-xl font-bold">{machines.length || picked ? "Other machines" : "Machines"}</h2>
          <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
            {picked && machines.length > 0 && (
              <MachineBox href={base} name="My machines" count={jobs.filter((w) => w.state !== "post" && machines.includes(w.machine)).reduce((n, w) => n + w.parts.length, 0)} active={false} />
            )}
            {plan.others.map((o) => (
              <MachineBox key={o.machine} href={`${base}?machine=${o.machine}`} name={machineLabel(o.machine)} count={o.parts} active={false} />
            ))}
          </div>
        </section>
      )}
      {plan.post.length > 0 && (
        <WorkSection title="To Post Process" count={plan.post.length} defaultOpen={false}>
          {cards(plan.post, true)}
        </WorkSection>
      )}
    </div>
  );
}

function WorkSection({ title, count, defaultOpen = true, children }: { title: string; count: number; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="space-y-3">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="press flex min-h-9 w-full items-center gap-3 text-left">
        <Chevron open={open} />
        <h2 className="display text-2xl font-bold">{title}</h2>
        <span className="rounded-full bg-raised px-2.5 py-0.5 text-sm font-bold text-fg-2 tabular-nums">{count}</span>
        <span className="h-0.5 flex-1 bg-line-strong" />
      </button>
      {open && children}
    </section>
  );
}

function WorkCard({ work: w, where, robotId, me, row, arrived, questionOf, onAskSheet, save, onMoved, onAskQa }: Shared & { work: Work; where: boolean }) {
  const { mode } = useMode();
  const statuses = pickableStatuses(mode);
  const canWork = mode !== "none" && (!statuses || statuses.includes(IN_PROCESS_STATUS));
  const [busy, startTransition] = useTransition();
  const [layout, setLayout] = useState(false);
  const mine = w.owner === me;
  const given = w.batch ?? w.from;
  const priority = BATCH_PRIORITIES.find((p) => p.value === given?.priority);
  const materials = [...new Set(w.members.map((p) => p.material ?? ""))];
  const material = materials.length === 1 ? materials[0] || "No material" : "Mixed materials";
  const what = `the ${machineLabel(w.machine)} ${material} batch`;
  const problems = w.batch ? fabBatchProblems(w.batch.machine, w.batch ? w.members : []) : [];
  const blocked = cantTake(w);
  const question = w.batch ? questionOf(w.batch.id) : null;
  const held = w.parts.filter(heldForQa).map((p) => p.id);
  const post = w.parts.filter(isPostProcessing).map((p) => p.id);
  // A loose part's row says it all; a batch says its material, who it's for and how urgent it is.
  const header = !!given || where || !!w.owner;
  const madeAlready = w.members.length - w.parts.length;

  const take = async () => {
    if (w.owner && !mine) {
      const yes = await askConfirm({
        title: w.state === "waiting" ? `Take ${w.owner}'s batch?` : `Take over from ${w.owner}?`,
        body: "It becomes yours.",
        confirm: "I'm on it",
      });
      if (!yes) return;
    }
    // Not drawn ahead of the save: the card moves up to You're making once it's really theirs.
    startTransition(async () => {
      const ids = w.parts.map((p) => p.id);
      const r = await safeAction(() => (w.batch ? startFabBatch(w.batch.id, w.owner) : takeFabParts(robotId, ids, w.from?.id ?? null)));
      if (r.error) toast(r.error, true);
      else onMoved(ids);
    });
  };
  const made = () => {
    const toQa: string[] = [];
    for (const { ids, changes } of allMade(w)) {
      const qa = ids.filter((id) => wouldGoToQa(w.parts.find((p) => p.id === id)!, changes));
      const on = ids.filter((id) => !qa.includes(id));
      if (qa.length) save(qa, { ...changes, qaHeld: true });
      if (on.length) save(on, changes);
      toQa.push(...qa);
    }
    if (toQa.length) onAskQa(toQa);
  };
  const putBack = () =>
    startTransition(async () => {
      const r = await safeAction(() => updateGroup(w.batch!.id, { madeBy: null }));
      if (r.error) toast(r.error, true);
      else save(w.parts.map((p) => p.id), atProcess(READY_STATUS));
    });

  const big = "min-h-12 flex-1 basis-40 justify-center text-lg font-bold active:scale-[0.98]";
  const buttons = !canWork ? null : !mine ? (
    w.owner ? (
      <button type="button" className="btn min-h-10 active:scale-[0.98]" onClick={() => void take()} disabled={busy}>
        {w.state === "waiting" ? "I'm on it" : "Take over"}
      </button>
    ) : (
      <button type="button" className={`btn-primary ${big}`} onClick={() => void take()} disabled={busy || !!blocked}>
        {busy ? "Starting…" : "I'm on it"}
      </button>
    )
  ) : w.state === "waiting" ? (
    <button type="button" className={`btn-primary ${big}`} onClick={() => void take()} disabled={busy}>
      {busy ? "Starting…" : "I'm on it"}
    </button>
  ) : w.state === "making" ? (
    <>
      <button type="button" className={`btn-primary ${big}`} onClick={made} disabled={busy}>
        All made
      </button>
      {w.batch && nothingMade(w) && (
        <button type="button" className="press min-h-9 px-2 text-sm font-semibold text-muted hover:text-fg active:scale-[0.98]" onClick={putBack} disabled={busy} title="Not started after all: anyone can take it again">
          Put back
        </button>
      )}
    </>
  ) : w.state === "made" ? (
    <>
      <button type="button" className={`btn-primary ${big}`} onClick={() => save(held, TO_QA, false)}>
        Move to QA
      </button>
      <button type="button" className={`btn ${big}`} onClick={() => save(held, TO_POST, false)}>
        Post processing first
      </button>
    </>
  ) : (
    <button type="button" className={`btn-primary ${big}`} onClick={() => save(post, { status: FINISHED_STATUS, add: { postDone: 1000 } }, false)}>
      Post processing done
    </button>
  );

  return (
    <article
      aria-label={w.batch || w.from ? what : partTitle(w.parts[0])}
      data-arrival={w.parts.some(arrived) ? "" : undefined}
      className={`min-w-0 space-y-3 rounded-2xl border-2 bg-surface p-3 shadow-sm ${mine ? "border-sky-400" : "border-line-strong"}`}
    >
      {header && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 dir="auto" className="min-w-0 truncate text-base font-bold text-fg">
            {material}
            {where && ` · ${machineLabel(w.machine)}`}
          </h3>
          {priority && (
            <span className="rounded-full px-2.5 py-0.5 text-xs font-bold text-white" style={{ backgroundColor: priority.color }} title="Priority">
              {priority.label}
            </span>
          )}
          {w.owner && !mine && (
            <span className="min-w-0 truncate rounded-full border border-line-strong px-2 py-0.5 text-xs font-semibold text-fg-2">
              {w.state === "waiting" ? "For" : "On it:"} <bdi translate="no">{w.owner}</bdi>
            </span>
          )}
          {w.batch && (
            <span className="ml-auto">
              <BatchDownloadMenu batch={w.batch} members={w.members} what={what} onLayout={() => setLayout(true)} />
            </span>
          )}
        </div>
      )}
      {problems.length > 0 && <p className="text-xs font-semibold text-red-600 dark:text-red-400">⚠ {problems.join(" · ")}</p>}
      <div className="divide-y divide-line">{w.parts.map((p) => row(p, !header, mine && w.state === "made"))}</div>
      {madeAlready > 0 && <p className="text-xs text-muted">{madeAlready === 1 ? "1 more part of it is already made." : `${madeAlready} more parts of it are already made.`}</p>}
      {w.batch && (w.batch.gcode || w.machine === "cnc") && <GcodeRow batch={w.batch} />}
      {question && canWork && w.batch && (
        <button
          type="button"
          onClick={() => onAskSheet(w.batch!.id, question)}
          className="press flex min-h-9 items-center gap-1 rounded-full bg-amber-400 px-3 text-xs font-bold text-slate-950 hover:bg-amber-300 active:scale-[0.98]"
        >
          <Icon name="layers" className="h-3.5 w-3.5" />
          {ASK_LABEL[question]}
        </button>
      )}
      {buttons && <div className="flex flex-wrap items-center gap-2">{buttons}</div>}
      {blocked && canWork && !mine && <p className="text-xs font-semibold text-red-600 dark:text-red-400">{blocked}: open the part to give it one.</p>}
      {layout && w.batch && <BatchLayoutDialog groupId={w.batch.id} name={[machineLabel(w.machine), material].join(" · ")} machine={w.batch.machine} open onClose={() => setLayout(false)} />}
    </article>
  );
}
