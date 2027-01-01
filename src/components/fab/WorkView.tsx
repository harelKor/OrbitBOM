"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { getMachine } from "@/config/machines";
import { gatherMyBatches, startFabBatch, takeFabParts, updateGroup } from "@/app/(app)/groups/actions";
import type { CardPart } from "@/components/bom/types";
import { heldForQa } from "@/components/bom/heldForQa";
import { wouldGoToQa } from "@/components/bom/MoveToQa";
import { useMode } from "@/components/shell/ModeContext";
import { useNothingText } from "@/components/shell/SearchStrip";
import { pickableStatuses } from "@/components/shell/mode";
import { Chevron } from "@/components/ui/Chevron";
import { Icon } from "@/components/ui/Icon";
import { Gradual } from "@/components/ui/Gradual";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { IN_PROCESS_STATUS, READY_STATUS } from "@/lib/fab";
import type { StockQuestion } from "@/lib/fab/stockPlan";
import type { PartChanges } from "@/lib/parts/changes";
import { safeAction } from "@/lib/safeAction";
import { BatchCard, OpenBatchContext } from "./BatchCard";
import type { StockAsk } from "./BatchStockWindow";
import { atProcess, type Batch } from "./fabModel";
import { MachineBox, MaterialFilters, useDropMaterial } from "./MachineFilters";
import { useWakeLock } from "@/components/assembly/useWakeLock";
import { allMade, alsoHere, cantTake, type AlsoHere, machineCounts, materialCounts, mineByStock, nothingMade, ofMaterial, oneMore, partsLeft, piecesMade, planWork, sentBackLine, type Work } from "./workModel";

const CNC = "cnc";
type Save = (ids: string[], changes: PartChanges, moves?: boolean) => void;
type Shared = {
  robotId: string;
  me: string;
  save: Save;
  onMoved: (ids: string[]) => void; // after "I'm on it": the sheet's question follows
  onStart: (ids: string[], auto: boolean) => void; // the CNC's "Before you press Start" (BeforeStart.tsx)
  // Parts held at their machine, made: the Done window asks where they go. `batch`: the card's, for its
  // offcut; `pick`: where they go unless changed there.
  onAskQa: (ids: string[], batch: string | null, pick?: "qa" | "pp") => void;
  onUndo: (ids: string[]) => void; // back out of Ready for QA
};
type Cards = {
  card: (p: CardPart, inBatch?: { batch: Batch; members: CardPart[] }, action?: React.ReactNode) => React.ReactNode;
  arrived: (p: CardPart) => boolean;
  questionOf: (batchId: string) => StockQuestion;
  onAskSheet: (batchId: string, ask: StockAsk) => void;
};
// What the big buttons need, handed past the cards: a card (memo) is only drawn again when its own part changes.
// `alsoOf`: the other parts of a card's material waiting at its machine, offered after "I'm on it" (alsoHere).
const ActionContext = createContext<(Shared & { alsoOf: (w: Work) => AlsoHere[] }) | null>(null);

const canStart = (mode: Parameters<typeof pickableStatuses>[0]) => {
  const statuses = pickableStatuses(mode);
  return mode !== "none" && (!statuses || statuses.includes(IN_PROCESS_STATUS));
};

const machineLabel = (id: string) => getMachine(id)?.name ?? id;

// Shop Fab for whoever makes the parts (Harel, 2026-12-25: "simple and quick"): machine boxes on top,
// then what you're on, what is for you, and the machines picked. The cards are Plan's, picture first,
// each with one big button for its next step. The materials of what is shown filter it (Harel, 2026-12-29).
export function WorkView({ jobs, everyJob, machines, picked, given = null, all, robotId, me, save, onMoved, onAskQa, onStart, onUndo, finished, boxes, only, material, ...cards }: Shared & Cards & {
  jobs: Work[];
  everyJob: Work[]; // the ones the page's filters hide too
  machines: string[];
  picked?: string;
  given?: string | null; // the batch a notification's link opens
  material: string | null; // ?mat=: the material box picked
  all: boolean;
  finished: Work[]; // the member's own batches that are made
  boxes: React.ReactNode; // Post Processing and To organise, left of the machines
  only: React.ReactNode; // what one of those shows, in place of the work
}) {
  const counts = machineCounts(jobs);
  const total = (list: { parts: number }[]) => list.reduce((n, m) => n + m.parts, 0);
  const nothing = useNothingText();
  // One machine of their own is the My machines box itself.
  const own = !only && !picked && !all && machines.length > 0;
  const mineOnly = own || (machines.length === 1 && picked === machines[0]);
  const everything = !only && !picked && !own;
  const planOf = (work: Work[], shown: readonly string[]) => planWork(work, { me, shown });
  const shown = picked ? [picked] : own ? machines : counts.map((c) => c.machine);
  const materials = materialCounts(planOf(jobs, shown), material);
  const mat = material && materials.has(material) ? material : null;
  useDropMaterial(!only && !!material && !mat);
  const plan = planOf(ofMaterial(jobs, mat), shown);
  // The phone stays awake while the member is making something (Harel, 2026-12-30: gloves on at the
  // machine); the hook lets go after ten minutes with no touch.
  useWakeLock(!only && plan.making.some((w) => w.state === "making"));
  const made = ofMaterial(finished, mat);
  // The boxes keep the material picked when there is some of it there.
  const href = (query: string, at: readonly string[]) => `/robots/${robotId}/fab${[query, mat && materialCounts(planOf(jobs, at)).has(mat) && `mat=${encodeURIComponent(mat)}`].filter(Boolean).reduce((s, q) => `${s}${s ? "&" : "?"}${q}`, "")}`;
  const { mode } = useMode();
  // Parts taken one by one before they were put together, or handed over in Plan: asked once per set,
  // so what the server leaves apart (a layout, a sheet each) isn't asked again and again.
  const gathered = useRef(new Set<string>());
  const mineSame = mineByStock(everyJob, me);
  const apart = [...mineSame.values()].filter((l) => l.length > 1).flatMap((l) => l.map((w) => w.key)).sort().join();
  const canWork = canStart(mode);
  useEffect(() => {
    if (!apart || !canWork || gathered.current.has(apart)) return;
    gathered.current.add(apart);
    void safeAction(() => gatherMyBatches(robotId));
  }, [apart, canWork, robotId]);
  // Read when "I'm on it" is pressed, from the page as it is then (a ref: the cards' context stays the same).
  const every = useRef(everyJob);
  useLayoutEffect(() => {
    every.current = everyJob;
  });
  const alsoOf = useCallback((w: Work) => (w.state === "waiting" ? alsoHere(w, every.current) : []), []);
  const shared = useMemo(() => ({ robotId, me, save, onMoved, onAskQa, onStart, onUndo, alsoOf }), [robotId, me, save, onMoved, onAskQa, onStart, onUndo, alsoOf]);
  // The linked batch starts open, in view.
  const holdsGiven = (list: Work[]) => (list.some((w) => w.key === given) ? given! : undefined);
  useEffect(() => {
    if (given) document.querySelector(`[data-batch-card="${CSS.escape(given)}"]`)?.scrollIntoView({ block: "center" });
  }, [given]);
  const grid = (list: Work[]) => list.map((w) => <WorkCard key={w.key} work={w} me={me} save={save} {...cards} />);
  return (
    <ActionContext.Provider value={shared}>
      <div className="space-y-6">
        <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
          {boxes}
          {machines.length > 0 && <MachineBox href={href("", machines)} name="My machines" count={total(counts.filter((c) => machines.includes(c.machine)))} active={mineOnly} />}
          {counts
            .filter((c) => machines.length !== 1 || c.machine !== machines[0])
            .map((c) => (
              <MachineBox key={c.machine} href={href(`machine=${c.machine}`, [c.machine])} name={machineLabel(c.machine)} count={c.parts} active={picked === c.machine} />
            ))}
          <MachineBox href={href("show=all", counts.map((c) => c.machine))} name="All machines" count={total(counts)} active={everything} />
          {/* A row of its own on a phone. */}
          {!only && (
            <div className="col-span-3 flex flex-wrap items-center gap-2 empty:hidden sm:contents">
              <MaterialFilters counts={materials} active={mat} />
            </div>
          )}
        </div>
        {only}
        {!only && <>
        {!jobs.length && <p className="text-sm text-subtle">{nothing("No parts are waiting to be made.")}</p>}
        {plan.making.length > 0 && (
          <FabSection title="You're making" count={partsLeft(plan.making)} openAtFirst={holdsGiven(plan.making) ?? (plan.making.length === 1 && plan.making[0].state === "making" ? plan.making[0].key : undefined)}>
            {grid(plan.making)}
          </FabSection>
        )}
        {plan.forMe.length > 0 && (
          <FabSection title="For you" count={partsLeft(plan.forMe)} openAtFirst={holdsGiven(plan.forMe)}>
            {grid(plan.forMe)}
          </FabSection>
        )}
        {plan.sections
          .filter((s) => s.work.length || !(everything || mat))
          .map((s) => (
            <FabSection key={s.machine} title={machineLabel(s.machine)} count={partsLeft(s.work)} empty={s.work.length ? undefined : nothing("Nothing is waiting here.")}>
              {grid(s.work)}
            </FabSection>
          ))}
        {made.length > 0 && (
          <FabSection title="Finished" count={made.length} defaultOpen={false}>
            {grid(made)}
          </FabSection>
        )}
        </>}
      </div>
    </ActionContext.Provider>
  );
}

// `openAtFirst`: the batch open from the start: the only one you're making, so its − and + are there at once.
export function FabSection({ title, count, defaultOpen = true, openAtFirst, empty, children }: { title: string; count: number; defaultOpen?: boolean; openAtFirst?: string; empty?: string /* shown in place of the cards */; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const [openBatch, setOpenBatch] = useState<string | null>(openAtFirst ?? null);
  return (
    <section className="space-y-3">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="press flex min-h-9 w-full items-center gap-3 text-left">
        <Chevron open={open} />
        <h2 className="display text-2xl font-bold">{title}</h2>
        <span className="rounded-full bg-raised px-2.5 py-0.5 text-sm font-bold text-fg-2 tabular-nums">{count}</span>
        <span className="h-0.5 flex-1 bg-line-strong" />
      </button>
      {!open ? null : !empty ? (
        <OpenBatchContext.Provider value={{ id: openBatch, set: setOpenBatch }}>
          {/* Two cards side by side on a phone. */}
          <div className="card-grid fab-grid" style={{ "--card-min": "180px" } as React.CSSProperties}>
            <Gradual>{children}</Gradual>
          </div>
        </OpenBatchContext.Provider>
      ) : (
        <p className="text-sm text-subtle">{empty}</p>
      )}
    </section>
  );
}

// A batch is Plan's batch card (a tap opens its parts), a loose part its own card. Parts that moved
// on together from another machine's batch show as one batch card with none of a batch's own tools.
function WorkCard({ work: w, me, save, card, arrived, questionOf, onAskSheet }: Cards & { work: Work; me: string; save: Save }) {
  const action = useMemo(() => w.state !== "done" && <WorkAction work={w} />, [w]);
  const { mode } = useMode();
  if (!w.batch && !w.from) return card(w.parts[0], undefined, action);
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
        sent: w.state === "sent",
        loose: !w.batch,
        pieces: w.state === "making" ? piecesMade(w) : null,
        sentBack: w.state === "sent" || w.state === "done" ? null : sentBackLine(w.parts),
        corner: w.batch && w.owner === me && w.state === "making" && mode !== "none" && nothingMade(w) && <PutBack work={w} />,
        who: w.owner && w.owner !== me && (
          <>
            <Avatar name={w.owner} size={16} className="mr-1 -ml-1 align-[-3px]" />
            {w.state === "waiting" ? "For" : "On it:"} <bdi translate="no">{w.owner}</bdi>
          </>
        ),
      }}
    />
  );
}

// The card's next step.
function WorkAction({ work: w }: { work: Work }) {
  const { robotId, me, save, onMoved, onAskQa, onStart, onUndo, alsoOf } = useContext(ActionContext)!;
  const { mode } = useMode();
  const canWork = canStart(mode);
  const [busy, startTransition] = useTransition();
  const mine = w.owner === me;
  const blocked = cantTake(w);
  const held = w.parts.filter(heldForQa).map((p) => p.id);

  const take = async () => {
    if (w.owner && !mine) {
      const yes = await askConfirm({
        title: w.state === "waiting" ? `Take ${w.owner}'s batch?` : `Take over from ${w.owner}?`,
        body: "It becomes yours.",
        confirm: "I'm on it",
      });
      if (!yes) return;
    }
    // It starts at once (Harel, 2026-12-31): the other parts of its material waiting here are offered
    // afterwards, in a toast, and join the member's batch of that material (lib/fab/gather.ts).
    const also = alsoOf(w);
    // Not drawn ahead of the save: the card moves up to You're making once it's really theirs.
    startTransition(async () => {
      const ids = w.parts.map((p) => p.id);
      const r = await safeAction(() => (w.batch ? startFabBatch(w.batch.id, w.owner) : takeFabParts(robotId, ids, w.from?.id ?? null)));
      if (r.error) return toast(r.error, true);
      onMoved(ids);
      if (w.machine === CNC) onStart(ids, true);
      if (also.length) offerOthers(robotId, also, onMoved);
    });
  };
  const one = w.state === "making" ? oneMore(w) : null;
  // "+1 made": the card's own "+" (Harel, 2026-12-30: the big button is the one pressed most). The last
  // piece before QA is held at the machine and the Done window asks where it goes, as after "All made".
  const plusOne = () => {
    if (!one) return;
    if (!wouldGoToQa(one.part, one.changes)) return save([one.part.id], one.changes);
    save([one.part.id], { ...one.changes, qaHeld: true });
    onAskQa([one.part.id], w.batch?.id ?? null);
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
    if (toQa.length) onAskQa(toQa, w.batch?.id ?? null);
  };
  const big = "min-h-11 w-full justify-center px-2 text-base font-bold active:scale-[0.98]";
  // Made, with nobody on it: anyone can send it on.
  const taken = mine || (!w.owner && w.state === "made");
  const buttons = !canWork ? null : w.state === "sent" ? (
    <UndoQa onUndo={() => onUndo(w.parts.map((p) => p.id))} />
  ) : !taken ? (
    w.owner ? (
      <button type="button" className="btn min-h-11 w-full justify-center active:scale-[0.98]" onClick={() => void take()} disabled={busy}>
        {w.state === "waiting" ? "I'm on it" : "Take over"}
      </button>
    ) : (
      <button type="button" className={`btn-primary ${big}`} onClick={() => void take()} disabled={busy || !!blocked}>
        {busy ? "Starting…" : (blocked ?? "I'm on it")}
      </button>
    )
  ) : w.state === "waiting" ? (
    <button type="button" className={`btn-primary ${big}`} onClick={() => void take()} disabled={busy}>
      {busy ? "Starting…" : "I'm on it"}
    </button>
  ) : w.state === "making" ? (
    one ? (
      <>
        <button type="button" className={`btn-primary ${big}`} onClick={plusOne} disabled={busy}>
          +1 made
        </button>
        <button type="button" className={`btn ${big}`} onClick={made} disabled={busy}>
          All made
        </button>
      </>
    ) : (
      // Several parts still counted: each one's own "+" is in the open batch.
      <button type="button" className={`btn-primary ${big}`} onClick={made} disabled={busy}>
        All made
      </button>
    )
  ) : (
    <>
      <button type="button" className={`btn-primary ${big}`} onClick={() => onAskQa(held, w.batch?.id ?? null, "qa")}>
        Move to QA
      </button>
      <button type="button" className={`btn ${big}`} onClick={() => onAskQa(held, w.batch?.id ?? null, "pp")}>
        P-P first
      </button>
    </>
  );

  return (
    buttons && (
      <div className="space-y-1.5">
        {buttons}
        {w.machine === CNC && w.state === "making" && mine && (
          <button type="button" className="press min-h-9 w-full text-sm font-semibold text-accent hover:underline active:scale-[0.98] pointer-coarse:min-h-10" onClick={() => onStart(w.parts.map((p) => p.id), false)}>
            Before Start
          </button>
        )}
      </div>
    )
  );
}

// "I'm on it" took one card; the other waiting parts of its material come along with one press.
function offerOthers(robotId: string, also: AlsoHere[], onMoved: (ids: string[]) => void) {
  const n = also.length;
  const takeThem = async () => {
    const ids = also.map((o) => o.part.id);
    const from = [...new Set(also.map((o) => o.from).filter((id): id is string => !!id))];
    const r = await safeAction(() => takeFabParts(robotId, ids, from));
    if (r.error) return toast(r.error, true);
    onMoved(ids);
  };
  toast(n === 1 ? "1 more part of this material waits here" : `${n} more parts of this material wait here`, false, { label: n === 1 ? "Add the other one" : `Add the ${n} others`, run: () => void takeThem() });
}

// On a card just moved to Post Processing or QA (Harel, 2026-12-26).
export const UndoQa = ({ onUndo }: { onUndo: () => void }) => (
  <button type="button" className="btn min-h-11 w-full justify-center px-2 text-base font-bold active:scale-[0.98]" onClick={onUndo} title="Back to where it was">
    Undo
  </button>
);

// A mis-tap on "I'm on it": the small × on the picture gives the batch back until a piece is counted.
function PutBack({ work: w }: { work: Work }) {
  const { save } = useContext(ActionContext)!;
  const [busy, startTransition] = useTransition();
  const putBack = () =>
    startTransition(async () => {
      const r = await safeAction(() => updateGroup(w.batch!.id, { madeBy: null }));
      if (r.error) toast(r.error, true);
      else save(w.parts.map((p) => p.id), { ...atProcess(READY_STATUS), keepLock: true });
    });
  return (
    <button type="button" className="overlay-btn" onClick={putBack} disabled={busy} aria-label="Put back" title="Not started after all: anyone can take it again">
      <Icon name="close" />
    </button>
  );
}
