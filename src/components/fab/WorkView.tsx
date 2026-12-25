"use client";

import { createContext, useContext, useMemo, useState, useTransition } from "react";
import { getMachine } from "@/config/machines";
import { startFabBatch, takeFabParts, updateGroup } from "@/app/(app)/groups/actions";
import type { CardPart } from "@/components/bom/types";
import { heldForQa } from "@/components/bom/heldForQa";
import { wouldGoToQa } from "@/components/bom/MoveToQa";
import { useMode } from "@/components/shell/ModeContext";
import { pickableStatuses } from "@/components/shell/mode";
import { Chevron } from "@/components/ui/Chevron";
import { Gradual } from "@/components/ui/Gradual";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { FINISHED_STATUS, IN_PROCESS_STATUS, READY_STATUS } from "@/lib/fab";
import type { StockQuestion } from "@/lib/fab/stockPlan";
import type { PartChanges } from "@/lib/parts/changes";
import { safeAction } from "@/lib/safeAction";
import { BatchCard, OpenBatchContext } from "./BatchCard";
import type { StockAsk } from "./BatchStockWindow";
import { BATCH_PRIORITIES, atProcess, isPostProcessing, type Batch } from "./fabModel";
import { MachineBox } from "./MachineFilters";
import { TO_POST, TO_QA } from "./MadeWindow";
import { allMade, cantTake, machineCounts, nothingMade, planWork, type Work } from "./workModel";

type Save = (ids: string[], changes: PartChanges, moves?: boolean) => void;
type Shared = {
  robotId: string;
  me: string;
  save: Save;
  onMoved: (ids: string[]) => void; // after "I'm on it": the sheet's question follows
  onAskQa: (ids: string[]) => void;
};
type Cards = {
  card: (p: CardPart, inBatch?: { batch: Batch; members: CardPart[] }, action?: React.ReactNode) => React.ReactNode;
  arrived: (p: CardPart) => boolean;
  questionOf: (batchId: string) => StockQuestion;
  onAskSheet: (batchId: string, ask: StockAsk) => void;
};
// What the big buttons need, handed past the cards: a card (memo) is only drawn again when its own part changes.
const ActionContext = createContext<Shared | null>(null);

const machineLabel = (id: string) => getMachine(id)?.name ?? id;

// Shop Fab for whoever makes the parts (Harel, 2026-12-25: "simple and quick"): machine boxes on top,
// then what you're on, what is for you, and the machines picked. The cards are Plan's, picture first,
// each with one big button for its next step.
export function WorkView({ jobs, machines, picked, all, robotId, me, save, onMoved, onAskQa, ...cards }: Shared & Cards & { jobs: Work[]; machines: string[]; picked?: string; all: boolean }) {
  const counts = machineCounts(jobs);
  const total = (list: { parts: number }[]) => list.reduce((n, m) => n + m.parts, 0);
  // One machine of their own is the My machines box itself.
  const own = !picked && !all && machines.length > 0;
  const mineOnly = own || (machines.length === 1 && picked === machines[0]);
  const everything = !picked && !own;
  const plan = planWork(jobs, { me, shown: picked ? [picked] : own ? machines : counts.map((c) => c.machine) });
  const base = `/robots/${robotId}/fab`;
  const grid = (list: Work[]) => list.map((w) => <WorkCard key={w.key} work={w} me={me} save={save} {...cards} />);
  return (
    <ActionContext.Provider value={{ robotId, me, save, onMoved, onAskQa }}>
      <div className="space-y-6">
        <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
          {machines.length > 0 && <MachineBox href={base} name="My machines" count={total(counts.filter((c) => machines.includes(c.machine)))} active={mineOnly} />}
          {counts
            .filter((c) => machines.length !== 1 || c.machine !== machines[0])
            .map((c) => (
              <MachineBox key={c.machine} href={`${base}?machine=${c.machine}`} name={machineLabel(c.machine)} count={c.parts} active={picked === c.machine} />
            ))}
          <MachineBox href={`${base}?show=all`} name="All machines" count={total(counts)} active={everything} />
        </div>
        {!jobs.length && <p className="text-sm text-subtle">No parts are waiting to be made.</p>}
        {plan.making.length > 0 && (
          <WorkSection title="You're making" count={plan.making.length}>
            {grid(plan.making)}
          </WorkSection>
        )}
        {plan.forMe.length > 0 && (
          <WorkSection title="For you" count={plan.forMe.length}>
            {grid(plan.forMe)}
          </WorkSection>
        )}
        {plan.sections
          .filter((s) => s.work.length || !everything)
          .map((s) => (
            <WorkSection key={s.machine} title={machineLabel(s.machine)} count={s.work.length}>
              {grid(s.work)}
            </WorkSection>
          ))}
        {plan.post.length > 0 && (
          <WorkSection title="To Post Process" count={plan.post.length} defaultOpen={false}>
            {grid(plan.post)}
          </WorkSection>
        )}
      </div>
    </ActionContext.Provider>
  );
}

function WorkSection({ title, count, defaultOpen = true, children }: { title: string; count: number; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const [openBatch, setOpenBatch] = useState<string | null>(null);
  return (
    <section className="space-y-3">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="press flex min-h-9 w-full items-center gap-3 text-left">
        <Chevron open={open} />
        <h2 className="display text-2xl font-bold">{title}</h2>
        <span className="rounded-full bg-raised px-2.5 py-0.5 text-sm font-bold text-fg-2 tabular-nums">{count}</span>
        <span className="h-0.5 flex-1 bg-line-strong" />
      </button>
      {!open ? null : count ? (
        <OpenBatchContext.Provider value={{ id: openBatch, set: setOpenBatch }}>
          {/* Two cards side by side on a phone. */}
          <div className="card-grid fab-grid" style={{ "--card-min": "180px" } as React.CSSProperties}>
            <Gradual>{children}</Gradual>
          </div>
        </OpenBatchContext.Provider>
      ) : (
        <p className="text-sm text-subtle">Nothing is waiting here.</p>
      )}
    </section>
  );
}

// A batch is Plan's batch card (a tap opens its parts), a loose part its own card. Parts that moved
// on together from another machine's batch show as one batch card with none of a batch's own tools.
function WorkCard({ work: w, me, save, card, arrived, questionOf, onAskSheet }: Cards & { work: Work; me: string; save: Save }) {
  const action = useMemo(() => <WorkAction work={w} />, [w]);
  if (!w.batch && w.parts.length === 1) return card(w.parts[0], undefined, action);
  const batch: Batch = w.batch ?? { ...w.from!, id: w.key, machine: w.machine, madeBy: null, gcode: null, onshapeLayoutUrl: null, stock: null };
  return (
    <BatchCard
      batch={batch}
      members={w.members}
      save={(ids, changes) => save(ids, changes)}
      card={card}
      draggable={false}
      memberNames={[]}
      me={me}
      arrival={w.parts.some(arrived)}
      question={w.batch ? questionOf(w.batch.id) : null}
      onAsk={w.batch ? (ask) => onAskSheet(w.batch!.id, ask) : undefined}
      work={{
        action,
        loose: !w.batch,
        who: w.owner && w.owner !== me && (
          <>
            {w.state === "waiting" ? "For" : "On it:"} <bdi translate="no">{w.owner}</bdi>
          </>
        ),
      }}
    />
  );
}

// The card's next step.
function WorkAction({ work: w }: { work: Work }) {
  const { robotId, me, save, onMoved, onAskQa } = useContext(ActionContext)!;
  const { mode } = useMode();
  const statuses = pickableStatuses(mode);
  const canWork = mode !== "none" && (!statuses || statuses.includes(IN_PROCESS_STATUS));
  const [busy, startTransition] = useTransition();
  const mine = w.owner === me;
  // The batch card shows its own priority; a single part shows the one it brought along.
  const priority = !w.batch && w.parts.length === 1 && BATCH_PRIORITIES.find((p) => p.value === w.from?.priority);
  const blocked = cantTake(w);
  const held = w.parts.filter(heldForQa).map((p) => p.id);
  const post = w.parts.filter(isPostProcessing).map((p) => p.id);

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

  const big = "min-h-11 w-full justify-center px-2 text-base font-bold active:scale-[0.98]";
  // Made, with nobody on it: anyone can send it on.
  const taken = mine || (!w.owner && (w.state === "made" || w.state === "post"));
  const buttons = !canWork ? null : !taken ? (
    w.owner ? (
      <button type="button" className="btn min-h-10 w-full justify-center active:scale-[0.98]" onClick={() => void take()} disabled={busy}>
        {w.state === "waiting" ? "I'm on it" : "Take over"}
      </button>
    ) : (
      <button type="button" className={`btn-primary ${big}`} onClick={() => void take()} disabled={busy || !!blocked} title={blocked ?? undefined}>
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
        <button type="button" className="press min-h-9 w-full px-2 text-sm font-semibold text-muted hover:text-fg active:scale-[0.98]" onClick={putBack} disabled={busy} title="Not started after all: anyone can take it again">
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
    <div className="space-y-1.5">
      {priority && (
        <span className="inline-block rounded-full px-2.5 py-0.5 text-xs font-bold text-white" style={{ backgroundColor: priority.color }} title="Priority">
          {priority.label}
        </span>
      )}
      {buttons}
    </div>
  );
}
