"use client";

import { usePhone } from "@/components/ui/usePhone";
import { shortDay } from "@/lib/dates";
import { useSearchParams } from "next/navigation";
import { useCallback, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { MACHINES, getMachine } from "@/config/machines";
import { createFabBatch, keepBatchOffcut, moveToFabBatch, removeFromGroup } from "@/app/(app)/groups/actions";
import { updatePart, updateParts } from "@/app/(app)/parts-actions";
import { BomProvider, type InventoryName } from "@/components/bom/BomContext";
import { matchesTopBar } from "@/components/bom/filter";
import { PartCard } from "@/components/bom/PartCard";
import { partTitle, type CardPart } from "@/components/bom/types";
import { useFilters } from "@/components/shell/FilterContext";
import { SearchStrip, useNothingText } from "@/components/shell/SearchStrip";
import { useCan, useMode } from "@/components/shell/ModeContext";
import { Chevron } from "@/components/ui/Chevron";
import { Icon } from "@/components/ui/Icon";
import { Gradual } from "@/components/ui/Gradual";
import { useById } from "@/components/ui/useById";
import { useSame } from "@/components/ui/useSame";
import { useEscape } from "@/components/ui/useEscape";
import { useBoxSelect } from "@/components/ui/useBoxSelect";
import { Segmented } from "@/components/ui/Segmented";
import { useStoredChoice } from "@/components/ui/useStoredChoice";
import { FINISHED_STATUS, fabStage, machinesOf, sortBatches, stockOf, type BatchNeed } from "@/lib/fab";
import { planPartUpdate, type PartChanges } from "@/lib/parts/changes";
import { askedOf, stockQuestion, type StockQuestion } from "@/lib/fab/stockPlan";
import { computeStatus, statusMachine, statusQuantity } from "@/lib/status";
import { FabPartListRow } from "./FabListRow";
import { useArrivalHalo } from "@/components/shell/Arrivals";
import { arrivalPage } from "@/lib/seen";

// Cards (the default) or List: horizontal rows, batches folding open below their row.
const LAYOUTS = ["cards", "list"] as const;
// Work: a member's own parts, simple. Plan: everything, for whoever hands out the work (Harel, 2026-12-25).
const VIEWS = ["work", "plan"] as const;
type FabMode = (typeof VIEWS)[number];

import { type FabLayout, DRAG_TYPE, SECTION_STATUS, partStage, batchStage, POST_PROCESSING, isPostProcessing, fabTint, common, materialKeyOf, inheritFromBatch, fabState, joinStatus, atProcess, canBatch, countsCleared, finishedSince, weekStartDay, type Batch, type Stage, type DragLoad } from "./fabModel";
import { askConfirm } from "@/components/ui/useConfirm";
import { MachineBox, MobileMachines, MaterialFilters, useDropMaterial } from "./MachineFilters";
import { OpenBatchContext, BatchCard } from "./BatchCard";
import { DoneWindow } from "./DoneWindow";
import { canStart, FabSection, UndoQa, WorkView } from "./WorkView";
import { QaDrawerWindow } from "./QaDrawerWindow";
import { BeforeStart } from "./BeforeStart";
import { JOB_KINDS, JOB_LABEL, JobTags } from "./JobTags";
import { useJobs } from "./useJobs";
import { heldForQa } from "@/components/bom/heldForQa";
import { Chip } from "@/components/ui/Chip";
import { toast } from "@/components/ui/Toaster";
import type { JobKind } from "@/lib/drawing/jobs";
import { OrganiseView } from "./PlaceView";
import { buildWork, finishedWork, isMovedOn, machineNow, offcutAfter, sameChanges, undoQa } from "./workModel";
import { homeOf, organiseState } from "@/lib/parts/keptIn";
import { BATCH_PRIORITIES } from "./fabModel";
import { MakerOptions } from "./MakerOptions";
import type { Priority } from "@/config/priorities";
import { BatchStockWindow, type OffcutAnswer, type StockAsk } from "./BatchStockWindow";
import { SuggestBatches } from "./SuggestBatches";
import { waitsForBatch } from "@/lib/fab/suggestBatches";
import { Notice } from "@/components/ui/Notice";
import { safeAction } from "@/lib/safeAction";
import { usePartSave } from "@/components/bom/usePartSave";
import { useSavedAhead } from "@/components/bom/useSavedAhead";
import { FabUpdates } from "./FabUpdates";
import type { FabUpdateNotice } from "@/lib/versions/fabUpdates";

const NO_IDS: string[] = [];

// Shop Fab in Work mode is WorkView. In Plan mode: machine boxes, then Released
// (loose parts), Batched (batches not started), In process and Finished (batches first, then parts), and
// for one machine its other parts. Material boxes (?mat=) filter all of it. The ＋ Batch button (or a
// long press on a Released card on a phone) picks cards of one material on one machine and turns
// them into a batch or adds them to an existing one; dragging a Released part on or a part onto a
// batch does it too. In both modes the Post Processing and To organise boxes (?show=) each show only their own parts.
export function FabView({
  parts,
  batches: sentBatches,
  needs: sentNeeds,
  robotId,
  robotName,
  inventory: sentInventory,
  isAdmin,
  memberNames,
  buildNames = [],
  me,
  myMachines = [],
  seenAt = null,
  updates = [],
}: {
  parts: CardPart[];
  batches: Batch[];
  needs?: Record<string, BatchNeed>; // by part: the assembly steps that wait for it, for the loose parts' order
  robotId: string;
  robotName: string;
  inventory: InventoryName[];
  isAdmin: boolean;
  memberNames: string[];
  buildNames?: string[]; // the Build team, first and yellow in a batch's "who makes it" (Harel, 2026-12-17)
  me: string;
  myMachines?: string[]; // the machines an admin gave this member (Members page): first in Work
  seenAt?: string | null; // when this member last opened Shop Fab, before this visit (src/lib/seen.ts)
  updates?: FabUpdateNotice[]; // parts updated from outside Shop Fab, this member's notices (FabUpdates)
}) {
  // Any team works the To Fab page; without a team (read only) nothing moves or changes.
  const work = useCan("work");
  // A refresh after a save sends everything again: what didn't change stays the same objects.
  const locked = useSame(useMemo(() => parts.map(fabState), [parts]));
  const batches = useSame(sentBatches);
  const needs = useSame(sentNeeds);
  const inventory = useSame(sentInventory);
  const bom = useMemo(() => ({ inventory, isAdmin, robotId }), [inventory, isAdmin, robotId]);
  // A change shows at once; `to` / `from` also move the parts between batches while the save runs.
  type Shown = { ids: string[]; changes: PartChanges; to?: CardPart["groups"][number]; from?: string | null };
  const draw = (state: typeof locked, { ids, changes, to, from }: Shown) =>
    state.map((p) => {
      if (!ids.includes(p.id)) return p;
      const groups = p.groups.filter((g) => g.id !== from && g.id !== to?.id);
      return { ...p, ...planPartUpdate(p, changes, "ui").set, groups: to ? [...groups, to] : groups };
    });
  const [saved, ahead] = useSavedAhead(locked, parts, draw);
  const [optimistic, addOptimistic] = useOptimistic(saved, draw);
  const [pending, startTransition] = useTransition();
  const savePart = usePartSave();
  const [error, setError] = useState<string | null>(null);
  // Each batch with where its parts are at its machine, as saved (not as tapped), and what its sheet
  // waits for (plan/batch-stock-moves.md, Harel 2026-12-24).
  const sheets = useMemo(() => {
    const all = batches.map((b) => {
      const members = locked.filter((p) => p.groups.some((g) => g.id === b.id));
      return { ...askedOf(b, members), machine: b.machine, members };
    });
    return new Map(all.map((b) => [b.id, { ...b, question: stockQuestion(b, all) }]));
  }, [batches, locked]);
  // The parts this member just moved, until the page comes back with them: if that started or
  // finished their batch's cutting, its sheet is asked about here and not on everyone's phone.
  const [moved, setMoved] = useState<{ ids: string[]; seen: CardPart[]; before: typeof sheets } | null>(null);
  const didMove = (ids: string[]) => setMoved({ ids, seen: locked, before: sheets });
  // Parts this change moves to Post Processing or QA: Work keeps them in their place, struck through, until
  // the member leaves, with Undo and their status to change back (Harel, 2026-12-27). In QA they're asked about: "In 400's QA drawer?" (Harel, 2026-12-26).
  const [sent, setSent] = useState<ReadonlyMap<string, { machine: string; before: CardPart }>>(() => new Map());
  const [askDrawer, setAskDrawer] = useState<string[]>([]);
  const [placed, setPlaced] = useState<ReadonlySet<string>>(() => new Set());
  const searchParams = useSearchParams();
  const { mode: team } = useMode();
  const [storedMode, storeMode] = useStoredChoice<FabMode>("orbit-fab-mode", VIEWS, team === "build" ? "work" : "plan");
  // The dashboard's "You have 2" opens on the member's own work (?mine=1), whatever they used last.
  // "You got a batch" opens there too, on that batch (?batch=).
  const [given] = useState(() => searchParams.get("batch"));
  const [toMine, setToMine] = useState(() => searchParams.get("mine") === "1" || !!given);
  const mode: FabMode = toMine ? "work" : storedMode;
  const planning = mode === "plan";
  // ?show=: only the parts to post-process, or only the ones to put away.
  const asksFor = searchParams.get("show");
  const show = asksFor === "post" || asksFor === "organise" ? asksFor : null;
  // `asks` false: the Done window already said where the parts are kept.
  const save = (ids: string[], changes: PartChanges, moves = true, asks = true) => {
    setError(null);
    const moving = optimistic.flatMap((p) => (ids.includes(p.id) ? [{ p, after: { ...p, ...planPartUpdate(p, changes, "ui").set } as CardPart }] : []));
    const toQa = moving.filter(({ p, after }) => computeStatus(p) !== FINISHED_STATUS && computeStatus(after) === FINISHED_STATUS && homeOf(after) === "qa").map((m) => m.p);
    // Into Post Processing from its machine, not called back from QA: "In the P-P Box?", asked the same way.
    const toBox = moving.filter(({ p, after }) => homeOf(after) === "pp" && homeOf(p) !== "pp" && computeStatus(p) !== FINISHED_STATUS && after.keptIn !== "pp").map((m) => m.p);
    // Done here, with another machine next: they used to leave the page without a word (Harel, 2027-01-01).
    const toNext = moving.filter(({ p, after }) => homeOf(after) === "machining" && homeOf(p) !== "machining" && statusMachine(p) !== statusMachine(after));
    // One that went to P-P and then to QA goes back to where it was before both.
    const on = moving.filter(({ p, after }) => isMovedOn(after) && computeStatus(p) !== computeStatus(after) && !(sent.has(p.id) && isMovedOn(p))).map((m) => m.p);
    const at = on.flatMap((before) => machineNow(before) ? [{ machine: machineNow(before)!, before }] : []);
    if (at.length && !planning && !show) setSent((s) => new Map([...s, ...at.map((x) => [x.before.id, x] as const)]));
    if (changes.keptIn !== undefined) setPlaced((s) => new Set([...s, ...ids]));
    startTransition(async () => {
      addOptimistic({ ids, changes });
      const r = await savePart(ids, changes, ahead({ ids, changes }));
      if (r.error) return setError(r.error);
      if (moves) didMove(ids);
      if (asks && (toQa.length || toBox.length || toNext.length)) setAskDrawer((a) => [...new Set([...a, ...[...toQa, ...toBox, ...toNext.map((m) => m.p)].map((p) => p.id)])]);
      if (asks && toNext.length) {
        const names = [...new Set(toNext.map((m) => getMachine(statusMachine(m.after) ?? "")?.name))];
        toast(names.length === 1 && names[0] ? `Next: ${names[0]}` : "On to their next machines", false, { label: "Undo", run: () => putBack(toNext.map((m) => m.p)) });
      }
    });
  };
  // Parts back to where they were on this page before a change, the pieces counted then with them.
  function putBack(before: CardPart[]) {
    for (const s of sameChanges(before.map((p) => ({ id: p.id, changes: undoQa(p) })))) save(s.ids, s.changes, false, false);
  }
  const undoSent = (ids: string[]) => {
    const back = ids.flatMap((id) => (sent.has(id) ? [{ id, changes: undoQa(sent.get(id)!.before) }] : []));
    for (const s of sameChanges(back)) save(s.ids, s.changes, false);
  };

  const [asked, setAsked] = useState<{ id: string; ask: StockAsk } | null>(null);
  // Sheet questions the Done window answered, or was told Later about: not asked again by themselves.
  const [answered, setAnswered] = useState<ReadonlyMap<string, StockQuestion>>(() => new Map());
  const autoAsk = (() => {
    if (!moved || moved.seen === locked || !work) return null;
    for (const b of sheets.values()) {
      if (!b.members.some((p) => moved.ids.includes(p.id)) || answered.get(b.id) === b.question) continue;
      // Only a question this change raised: one answered "Later" stays on the card's button. Which sheet to
      // take, or whether it's the same one, is never asked by itself, only from that button (Harel, 2026-12-28).
      if (b.question && b.question !== "take" && b.question !== "same" && b.question !== moved.before.get(b.id)?.question) return { id: b.id, ask: b.question as StockAsk };
    }
    return null;
  })();
  // The page is back and nothing is asked: a change someone else makes later isn't this member's.
  if (moved && moved.seen !== locked && !autoAsk) setMoved(null);
  const sheetOf = asked && sheets.get(asked.id);
  const stillAsked = asked && sheetOf && (asked.ask === "another" || asked.ask === "offcut" || sheetOf.question === asked.ask) ? asked : null;
  const stockAsk = stillAsked ?? autoAsk;
  const stockBatch = stockAsk && sheets.get(stockAsk.id);
  const closeStock = () => {
    setAsked(null);
    setMoved(null);
  };

  const saveFor = useById((id, changes: PartChanges) => save([id], changes));

  const run = (task: () => Promise<{ error?: string }>) => {
    setError(null);
    startTransition(async () => {
      const r = await safeAction(() => task());
      if (r.error) setError(r.error);
    });
  };
  // Parts in Post Processing checked off this visit: they stay in their place in the batch, struck
  // through, until the member leaves.
  const [postChecked, setPostChecked] = useState<Set<string>>(() => new Set());
  const markPost = (id: string, on: boolean) =>
    setPostChecked((c) => {
      const next = new Set(c);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  // The check moves the part to Ready for QA with all of it post-processed; undo puts it back.
  const checkPost = (p: CardPart) => {
    const undo = postChecked.has(p.id);
    const need = statusQuantity(p);
    markPost(p.id, !undo);
    // Steps from the saved count (clamped to the amount there), never this page's copy of it.
    save([p.id], undo ? { status: POST_PROCESSING, add: { postDone: -1 } } : { status: FINISHED_STATUS, add: { postDone: Math.min(need, 1000) } });
  };
  // − / + count the pieces post-processed; the part leaves Post Processing only once all are done.
  const countPost = (p: CardPart, n: number) => {
    const need = statusQuantity(p);
    const done = Math.min(Math.max(n, 0), need);
    const wasChecked = postChecked.has(p.id);
    // Sent as a step from the saved count, so two phones counting the same part both count.
    const add = { postDone: done - p.postDone };
    if (done >= need && !wasChecked) {
      markPost(p.id, true);
      save([p.id], { add, status: FINISHED_STATUS });
    } else if (done < need && wasChecked) {
      markPost(p.id, false);
      save([p.id], { add, status: POST_PROCESSING });
    } else save([p.id], { add });
  };

  const machine = useFabMachine();
  const { filters } = useFilters();
  const nothing = useNothingText();
  // Parts that arrived (Released, In process, Post Processing) since this member's last visit
  // glow until the first press anywhere (Harel, 2026-11-05).
  const halo = useArrivalHalo(seenAt, me);
  const arrived = (p: CardPart) => halo(p) && arrivalPage(p, robotId)?.page === `fab:${robotId}`;
  const [pickedLayout, setLayout] = useStoredChoice("orbit-fab-view", LAYOUTS, "cards");
  const phone = usePhone();
  const [fab, setFab] = useState(false);
  // Picking parts on a phone is always small rows: one big card filled the screen (Harel, 2026-12-25). Work is always cards.
  const layout: FabLayout = !planning ? "cards" : fab && phone ? "list" : pickedLayout;
  const setMode = (m: FabMode) => {
    setToMine(false);
    startFab(false);
    storeMode(m);
  };
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pickedMachine, setPickedMachine] = useState("");
  const [forWhom, setForWhom] = useState(""); // a new batch's person ("" = whoever starts it)
  const [newPriority, setNewPriority] = useState<Priority>("normal");
  const [target, setTarget] = useState(""); // the batch ＋ Batch adds to ("" = a new one)
  // Long-pressing a Released card on a phone turns on Fab with that card picked.
  const press = useRef<{ timer: number | null; fired: boolean }>({ timer: null, fired: false });
  const endPress = () => {
    if (press.current.timer) clearTimeout(press.current.timer);
    press.current.timer = null;
  };
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleFor = useById(toggle);

  const onMachine = (p: CardPart) => !machine || machinesOf(p).includes(machine);

  // Per-machine counts of the parts in the queue, for the boxes.
  const counts = useMemo(() => {
    const byMachine = new Map<string, number>();
    const byMaterial = new Map<string, number>();
    const materialsOn = new Map<string, Set<string>>(); // machine -> materials of its queue parts
    let total = 0;
    for (const p of optimistic) {
      if (!fabStage(p)) continue;
      total += 1;
      const key = materialKeyOf(p);
      for (const m of machinesOf(p)) {
        byMachine.set(m, (byMachine.get(m) ?? 0) + 1);
        materialsOn.set(m, (materialsOn.get(m) ?? new Set()).add(key));
      }
      if (!machine || machinesOf(p).includes(machine)) byMaterial.set(key, (byMaterial.get(key) ?? 0) + 1);
    }
    return { total, byMachine, byMaterial, materialsOn };
  }, [optimistic, machine]);

  // ?mat= : the material filter box picked. A material with no parts on the machine picked is
  // dropped, so switching machines never leaves an empty filter.
  const rawMat = searchParams.get("mat");
  const mat = rawMat && counts.byMaterial.has(rawMat) ? rawMat : null;
  const matchesMat = (p: CardPart) => !mat || materialKeyOf(p) === mat;
  useDropMaterial(planning && !!rawMat && !mat); // Work checks it against its own cards
  const base = `/robots/${robotId}/fab`;
  // Machine boxes keep the material picked when that machine has parts of it.
  const machineHref = (id: string | null) => {
    const q = new URLSearchParams();
    if (id) q.set("machine", id);
    if (mat && (!id || counts.materialsOn.get(id)?.has(mat))) q.set("mat", mat);
    return q.size ? `${base}?${q}` : base;
  };

  // Finished folds to this week (FAB-12, audit 2026-12-20): Sunday in Israel, once per page load.
  const [week] = useState(() => weekStartDay());
  const thisWeek = (p: CardPart) => finishedSince(p, week);
  const [showEarlier, setShowEarlier] = useState(false);
  const view = useMemo(() => {
    const shownBatches = batches
      .map((b) => ({ ...b, members: optimistic.filter((p) => p.groups.some((g) => g.id === b.id)) }))
      .filter(
        (b) =>
          (machine ? (b.machine ? b.machine === machine : b.members.some(onMachine)) : true) &&
          // A batch whose parts all left it stays while its offcut waits for an answer.
          (b.members.length ? b.members.some((p) => matchesTopBar(p, filters) && matchesMat(p)) : sheets.get(b.id)?.question === "keep"),
      );
    const batched = new Set(shownBatches.flatMap((b) => b.members.map((p) => p.id)));
    const loose = optimistic.filter((p) => !batched.has(p.id) && onMachine(p) && matchesTopBar(p, filters) && matchesMat(p));
    // Batches still to make go by priority, then the oldest first; finished ones stay by name.
    const queue = sortBatches(shownBatches);
    const batchesIn = (stage: Stage) => (stage === "finished" ? shownBatches : queue).filter((b) => batchStage(b.members, b.machine) === stage);
    // Each part shows once per section: in its batch, or in the section of its status.
    return {
      batches: { readyToFab: batchesIn("readyToFab"), inProcess: batchesIn("inProcess"), finished: batchesIn("finished").filter((b) => b.members.some(thisWeek)) },
      ready: loose.filter((p) => partStage(p) === "ready"),
      inProcess: loose.filter((p) => partStage(p) === "inProcess"),
      finished: loose.filter((p) => partStage(p) === "finished" && thisWeek(p)),
      // Finished before this week: under the Earlier fold (FAB-12).
      earlier: {
        batches: batchesIn("finished").filter((b) => !b.members.some(thisWeek)),
        parts: loose.filter((p) => partStage(p) === "finished" && !thisWeek(p)),
      },
      other: machine ? loose.filter((p) => !partStage(p)) : [],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onMachine, matchesMat and thisWeek only read `machine`, `mat` and `week`
  }, [optimistic, batches, sheets, filters, machine, mat, week]);

  // Work mode's cards.
  const { jobs, shownJobs, finished } = useMemo(() => {
    const shown = (w: { members: CardPart[] }) => w.members.some((p) => matchesTopBar(p, filters));
    const jobs = buildWork(batches, optimistic, new Map([...sent].map(([id, s]) => [id, s.machine])), needs);
    return { jobs, shownJobs: jobs.filter(shown), finished: finishedWork(batches, optimistic, jobs, me).filter(shown) };
  }, [batches, optimistic, filters, sent, me, needs]);
  // The parts to post-process, by their batches' order; checked-off ones keep their place.
  const post = useMemo(() => {
    const order = new Map(sortBatches(batches).map((b, i) => [b.id, i]));
    const at = (p: CardPart) => Math.min(...p.groups.map((g) => order.get(g.id) ?? Infinity), Infinity);
    return optimistic
      .filter((p) => ((isPostProcessing(p) && fabStage(p)) || postChecked.has(p.id)) && matchesTopBar(p, filters))
      .sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)));
  }, [optimistic, batches, filters, postChecked]);
  const postLeft = post.filter((p) => !postChecked.has(p.id)).length;
  // What each one's drawing asks for there: "all the tapping" is one list (Harel, 2027-01-01).
  const postJobs = useJobs(show === "post" ? post.map((p) => p.id) : NO_IDS);
  const [pickedJob, setJobKind] = useState<JobKind | null>(null);
  const hasJob = (p: CardPart, kind: JobKind) => !!postJobs?.[p.id]?.jobs.some((j) => j.kind === kind);
  const jobPicks = JOB_KINDS.map((kind) => ({ kind, n: post.filter((p) => !postChecked.has(p.id) && hasJob(p, kind)).length })).filter((j) => j.n > 0);
  const jobKind = jobPicks.some((j) => j.kind === pickedJob) ? pickedJob : null;
  const organise = useMemo(() => optimistic.filter((p) => organiseState(p) && matchesTopBar(p, filters)), [optimistic, filters]);
  // Parts whose last piece "All made" or "+1 made" just counted: the Done window asks where they go
  // (QA, or Post Processing first), whether they're put in their place, and the offcut when this
  // count finished the batch's sheet. `before`: the sheet's question before the count, so the offcut is
  // only asked when this member's count raised it.
  // `was`: the parts as this page had them before the count, for "Wrong, undo"; none when they were held already.
  const [done, setDone] = useState<{ ids: string[]; batch: string | null; before: StockQuestion; was: CardPart[] } | null>(null);
  const askDone = (ids: string[], batch: string | null) =>
    setDone({ ids, batch, before: batch ? (sheets.get(batch)?.question ?? null) : null, was: optimistic.filter((p) => ids.includes(p.id) && !heldForQa(p)) });
  // The same window for one part on its own card in Work: after its last "+", or from its Move stage.
  const stageFor = useById((id) => {
    const p = optimistic.find((x) => x.id === id);
    askDone([id], batches.find((b) => p?.groups.some((g) => g.id === b.id))?.id ?? null);
  });
  // The ones not moved on meanwhile (on another phone).
  const doneParts = done ? optimistic.filter((p) => done.ids.includes(p.id) && !isMovedOn(p)) : [];
  const doneSheet = (() => {
    const b = done?.batch ? sheets.get(done.batch) : undefined;
    if (!b?.stock || !work || done!.before === "keep") return null;
    const members = optimistic.filter((p) => p.groups.some((g) => g.id === b.id));
    return offcutAfter(b.id, [...sheets.values()], members) ? { batchId: b.id, info: b.stock } : null;
  })();
  const confirmDone = (saves: { ids: string[]; changes: PartChanges }[], offcut: OffcutAnswer) => {
    // Not a move at the machine: the count was. Where they're kept is answered here, not asked again.
    for (const s of saves) save(s.ids, s.changes, false, false);
    if (doneSheet && offcut) {
      if ("keep" in offcut) {
        const { batchId, info } = doneSheet;
        run(() => keepBatchOffcut(batchId, info.stamp, offcut.keep));
      }
      if ("keep" in offcut || offcut.asked) setAnswered((a) => new Map([...a, [doneSheet.batchId, "keep"]]));
    }
    setDone(null);
  };

  // "I'm on it" on the CNC, or the card's own button: what to look at before Start.
  const [starting, setStarting] = useState<{ ids: string[]; auto: boolean } | null>(null);
  const doneStarting = useCallback(() => setStarting(null), []);
  const beforeStart = useCallback((ids: string[], auto: boolean) => setStarting({ ids, auto }), []);

  // Suggest batches: the loose parts on screen that nothing has started on.
  const [suggesting, setSuggesting] = useState(false);
  const loose = useMemo(() => [...view.ready, ...view.inProcess].filter((p) => waitsForBatch(p) && !p.groups.some((g) => batches.some((b) => b.id === g.id))), [view, batches]);

  const earlierCount = view.earlier.batches.length + view.earlier.parts.length;

  // While picking a fab: the machine every pick is at now. Picks of several stocks make one batch
  // per stock (createFabBatch); a part with no material can't be batched (audit 2026-11-20).
  const picked = optimistic.filter((p) => selected.has(p.id));
  const atNow = (p: CardPart) => (statusMachine(p) ? [statusMachine(p)!] : []);
  const sharedMachines = machine ? [machine] : common(picked.map(atNow));
  const fabMachine = machine ?? (sharedMachines.includes(pickedMachine) ? pickedMachine : sharedMachines[0]);
  // The batches ＋ Batch can add to: unfinished ones on the machine (and of the material) of
  // the picks.
  const openBatches = batches
    .map((b) => ({ ...b, members: optimistic.filter((p) => p.groups.some((g) => g.id === b.id)) }))
    .filter((b) => b.members.length > 0 && batchStage(b.members, b.machine) !== "finished");
  const batchMaterial = (b: { members: CardPart[] }) => b.members.find((p) => p.material)?.material ?? "";
  const fitsBatch = (p: CardPart, b: Batch & { members: CardPart[] }) =>
    !!stockOf(p) && (!b.machine || statusMachine(p) === b.machine) && (!batchMaterial(b) || stockOf(p) === stockOf({ material: batchMaterial(b) }));
  const targetOptions = openBatches.filter((b) => (!machine || !b.machine || b.machine === machine) && picked.every((p) => fitsBatch(p, b)));
  const targetBatch = targetOptions.find((b) => b.id === target) ?? null;
  const batchOf = (p: CardPart) => batches.find((b) => p.groups.some((g) => g.id === b.id))?.id ?? null;
  // Only loose parts can be picked: a part already in a batch stays there. A part needs a material
  // and to be at the batch's machine now.
  const canPick = (p: CardPart) =>
    selected.has(p.id) ||
    (!batchOf(p) &&
      canBatch(p) &&
      (targetBatch
        ? fitsBatch(p, targetBatch)
        : !!stockOf(p) && atNow(p).some((m) => (picked.length ? sharedMachines : machine ? [machine] : MACHINES.map((x) => x.id as string)).includes(m))));
  // These join the picks, one by one, by the rules of a tap.
  const pickToo = (ids: string[]) => {
    const acc = [...picked];
    for (const id of ids) {
      const p = optimistic.find((x) => x.id === id);
      if (!p || selected.has(id) || acc.includes(p) || batchOf(p) || !canBatch(p)) continue;
      const machines = machine ? [machine] : acc.length ? common(acc.map(atNow)) : MACHINES.map((x) => x.id as string);
      const fits = targetBatch ? fitsBatch(p, targetBatch) : !!stockOf(p) && atNow(p).some((m) => machines.includes(m));
      if (fits) acc.push(p);
    }
    setSelected(new Set(acc.map((p) => p.id)));
  };
  // While picking, a long press (or a mouse drag) draws a box (Harel, 2026-11-17). The cards it
  // crosses join one by one by the same rules as a tap: loose parts with a material at the machine
  // of the picks so far (or fitting the batch picked).
  const boxRef = useBoxSelect({
    enabled: fab,
    selector: '[id^="part-"]',
    keyOf: (el) => el.id.slice("part-".length),
    onBox: (ids) => pickToo(ids),
  });
  // "All" beside a section while picking: its parts that can join. Not while they're at several
  // machines, where it would have to guess one: a machine's box or the first pick says which.
  const pickAll = (list: CardPart[]) => {
    const can = fab ? list.filter((p) => !selected.has(p.id) && canPick(p)) : [];
    if (can.length < 2 || new Set(can.flatMap(atNow)).size !== 1) return null;
    return (
      <button type="button" className="btn min-h-9 shrink-0 px-3 text-sm font-semibold active:scale-[0.98]" onClick={() => pickToo(can.map((p) => p.id))}>
        {`All (${can.length})`}
      </button>
    );
  };
  const startFab = (on: boolean) => {
    setFab(on);
    setSelected(new Set());
    setTarget("");
    setForWhom("");
    setNewPriority("normal");
    // A phone goes straight to the parts that can be picked, past the boxes (Harel, 2026-12-25).
    if (on && phone) requestAnimationFrame(() => document.getElementById("fab-released")?.scrollIntoView({ block: "start" }));
  };
  useEscape(fab, () => startFab(false));
  // Batches show no name (BatchCard): the Fab bar tells them apart by machine, material and day.
  const batchLabel = (b: Batch & { members: CardPart[] }) =>
    [b.machine && (getMachine(b.machine)?.name ?? b.machine), batchMaterial(b) || "No material", shortDay(b.createdAt)].filter(Boolean).join(" · ");
  const submitFab = () =>
    startTransition(async () => {
      let r: { error?: string };
      if (targetBatch) r = await safeAction(() => moveToFabBatch(targetBatch.id, [...selected], null, joinStatus(targetBatch.members)));
      else r = await safeAction(() => createFabBatch(robotId, [...selected], fabMachine!, undefined, undefined, { madeBy: forWhom || null, priority: newPriority }));
      setError(r.error ?? null);
      if (r.error) return;
      startFab(false);
      didMove([...selected]);
    });

  // A To Fab card; its status can be changed on its own, inside a batch or loose: a Released part may
  // start without a batch (Harel, 2026-12-25). Inside a batch a part missing its
  // machine or material gets a glowing button that copies them from the rest of the batch.
  // `action`: Work mode's big button.
  const card = (p: CardPart, inBatch?: { batch: Batch; members: CardPart[] }, action?: React.ReactNode) => {
    const pickable = fab && canPick(p);
    const ownStatus = !!inBatch || (!fab && (partStage(p) === "ready" || partStage(p) === "inProcess"));
    const inherit = inBatch && (!p.material || !machinesOf(p).length) ? inheritFromBatch(p, inBatch.batch, inBatch.members) : null;
    // A loose Released part with no material says why it can't be batched (audit 2026-11-20).
    const noStock = !inBatch && partStage(p) === "ready" && !stockOf(p) && (
      <span
        className="rounded-full bg-red-600 px-2 py-0.5 text-[0.6875rem] font-bold text-white shadow-sm"
        title="No material: it can't join a batch until it has one"
      >
        No material
      </span>
    );
    // A loose Released card: a long press on a phone starts the Fab picking with it.
    const longPress = work && planning && !fab && !inBatch && partStage(p) === "ready";
    const spark = inherit && work && (
      <button
        type="button"
        onClick={() => save([p.id], inherit)}
        className="press flex h-7 w-7 animate-pulse items-center justify-center rounded-full border border-amber-300 bg-amber-400 text-slate-950 shadow-[0_0_12px_3px_rgba(245,158,11,0.65)] hover:animate-none active:scale-[0.98]"
        aria-label={`Give ${partTitle(p)} the batch's machine and material`}
        title={`No ${[!p.material && "material", !machinesOf(p).length && "machine"].filter(Boolean).join(" or ")}: take the batch's`}
      >
        <Icon name="spark" className="h-4 w-4" />
      </button>
    );
    return (
      <div
        key={p.id}
        draggable={!fab && work && planning}
        onDragStart={(e) => {
          endPress();
          e.stopPropagation(); // a card inside an open batch moves alone
          e.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ ids: [p.id], from: partStage(p), batch: batchOf(p), whole: false } satisfies DragLoad));
        }}
        {...(longPress && {
          onPointerDown: (e: React.PointerEvent) => {
            if (e.pointerType !== "touch") return;
            endPress();
            press.current.fired = false;
            press.current.timer = window.setTimeout(() => {
              press.current = { timer: null, fired: true };
              navigator.vibrate?.(30);
              setFab(true);
              setTarget("");
              setSelected(new Set(canPick(p) ? [p.id] : []));
              // The cards turn into rows: keep the held one on screen.
              if (phone) requestAnimationFrame(() => document.getElementById(`part-${p.id}`)?.scrollIntoView({ block: "center" }));
            }, 500);
          },
          onPointerUp: endPress,
          onPointerCancel: endPress,
          onPointerLeave: endPress,
          onContextMenu: (e: React.MouseEvent) => {
            if (press.current.timer || press.current.fired) e.preventDefault();
          },
          style: { WebkitTouchCallout: "none" } as React.CSSProperties,
        })}
        onClickCapture={(e) => {
          // The tap that ends a long press doesn't also open the part.
          if (!press.current.fired) return;
          press.current.fired = false;
          e.stopPropagation();
          e.preventDefault();
        }}
        className={fab && !pickable ? "opacity-40" : undefined}
        data-arrival={arrived(p) ? "" : undefined}
      >
        {layout === "list" ? (
          <FabPartListRow
            part={p}
            save={saveFor(p.id)}
            editStatus={ownStatus}
            style={fabTint(p)}
            selected={selected.has(p.id)}
            onToggleSelect={pickable ? toggleFor(p.id) : undefined}
            lead={spark || noStock}
          />
        ) : (
          <PartCard
            part={p}
            save={saveFor(p.id)}
            fabCounter
            fabStatusEditable={ownStatus}
            style={fabTint(p)}
            selected={selected.has(p.id)}
            onToggleSelect={pickable ? toggleFor(p.id) : undefined}
            thumbBadge={spark || noStock}
            action={action}
            onStage={!planning && canStart(team) ? stageFor(p.id) : undefined}
          />
        )}
      </div>
    );
  };
  // Work's cards are Plan's own; a part in Post Processing counts the pieces post-processed.
  const workCard = (p: CardPart, inBatch?: { batch: Batch; members: CardPart[] }, action?: React.ReactNode) =>
    sent.has(p.id) && isMovedOn(p) ? (
      <PartCard key={p.id} part={p} save={saveFor(p.id)} fabCounter fabStatusEditable style={fabTint(p)} checked action={action ?? <UndoQa onUndo={() => undoSent([p.id])} />} />
    ) : isPostProcessing(p) ? (
      <PartCard key={p.id} part={p} save={saveFor(p.id)} post={{ done: p.postDone, onChange: (n) => countPost(p, n) }} action={action} />
    ) : card(p, inBatch, action);
  const boxes = (
    <>
      {(postLeft > 0 || show === "post") && <MachineBox href={`${base}?show=post`} name="Post Processing" count={postLeft} active={show === "post"} tone="post" onClick={() => startFab(false)} />}
      {(organise.length > 0 || show === "organise") && <MachineBox href={`${base}?show=organise`} name="To organise" count={organise.filter((p) => organiseState(p) === "todo").length} active={show === "organise"} tone="organise" onClick={() => startFab(false)} />}
    </>
  );
  const only = show === "post" ? (
    <FabSection title="Post Processing" count={postLeft} empty={post.length ? undefined : nothing("No parts are waiting for post-processing.")}>
      {jobPicks.length > 1 && (
        <div className="flex flex-wrap gap-1.5" style={{ gridColumn: "1 / -1" }}>
          {jobPicks.map(({ kind, n }) => (
            <Chip key={kind} on={jobKind === kind} onClick={() => setJobKind(jobKind === kind ? null : kind)}>
              {`${JOB_LABEL[kind]} · ${n}`}
            </Chip>
          ))}
        </div>
      )}
      {post.filter((p) => !jobKind || hasJob(p, jobKind)).map((p) => (
        <PartCard
          key={p.id}
          part={p}
          save={saveFor(p.id)}
          showSystem
          thumbBadge={<JobTags jobs={postJobs?.[p.id]} />}
          checked={postChecked.has(p.id)}
          onCheck={() => checkPost(p)}
          checkFrom={POST_PROCESSING}
          checkTo={FINISHED_STATUS}
          post={{ done: p.postDone, onChange: (n) => countPost(p, n) }}
        />
      ))}
    </FabSection>
  ) : show === "organise" ? (
    <OrganiseView parts={organise} placed={placed} saveFor={saveFor} save={save} />
  ) : null;
  // Parts dropped on a batch show in it straight away; a failed save puts them back.
  // A drag that would take counted pieces away asks first (audit 2026-11-25, FAB-2).
  const askIfClearing = async (ids: string[], changes: PartChanges) => {
    const n = countsCleared(optimistic.filter((p) => ids.includes(p.id)), changes);
    if (!n) return true;
    return askConfirm({
      title: n === 1 ? "Clear the pieces counted?" : `Clear the pieces counted on ${n} parts?`,
      body: "Moving here starts the process over: the pieces counted at it go back to 0.",
      confirm: "Move",
      danger: true,
    });
  };
  const moveInto = async (b: Batch & { members: CardPart[] }, load: DragLoad) => {
    const status = joinStatus(b.members);
    if (status && !(await askIfClearing(load.ids, atProcess(status)))) return;
    setError(null);
    startTransition(async () => {
      const color = b.members.flatMap((p) => p.groups).find((g) => g.id === b.id)?.color ?? null;
      addOptimistic({ ids: load.ids, changes: status ? atProcess(status) : {}, to: { id: b.id, name: b.name, color }, from: load.batch });
      const r = await safeAction(() => moveToFabBatch(b.id, load.ids, load.batch, status));
      if (r.error) setError(r.error);
      else didMove(load.ids);
    });
  };
  const batchCard = (b: Batch & { members: CardPart[] }, position: number) => (
    <BatchCard
      key={b.id}
      position={position}
      batch={b}
      members={b.members}
      save={save}
      card={card}
      layout={layout}
      draggable={!fab && work}
      memberNames={memberNames}
      buildNames={buildNames}
      me={me}
      onDropParts={fab || !work ? undefined : (load) => void moveInto(b, load)}
      arrival={b.members.some(arrived)}
      question={sheets.get(b.id)?.question}
      onAsk={(ask) => setAsked({ id: b.id, ask })}
    />
  );
  const machinesWithParts = MACHINES.filter((m) => counts.byMachine.has(m.id));
  // The machine a loose part is batched on: the one it's at now.
  const batchMachine = (p: CardPart) => statusMachine(p);
  const drop = (stage: Stage) => async (load: DragLoad) => {
    if (!load.ids.length) return;
    const status = SECTION_STATUS[stage];
    if (!(stage === "ready" && load.whole) && load.from !== stage && !(await askIfClearing(load.ids, atProcess(status)))) return;
    if (stage === "ready") {
      // Released takes loose parts only: a part dragged out of a batch leaves it.
      if (load.whole) return;
      if (load.batch) {
        // Out of its batch and back to Released, both on screen at once.
        const from = load.batch;
        setError(null);
        startTransition(async () => {
          addOptimistic({ ids: load.ids, changes: atProcess(status), from });
          const out = await safeAction(() => removeFromGroup(from, load.ids[0]));
          if (out.error) return setError(out.error);
          const r = load.ids.length === 1 ? await safeAction(() => updatePart(load.ids[0], atProcess(status))) : await safeAction(() => updateParts(load.ids, atProcess(status)));
          if (r.error) setError(r.error);
        });
      } else if (load.from !== "ready") save(load.ids, atProcess(status));
      return;
    }
    // A loose part moved onto Batched gets a new batch of its own; onto In process it starts on its
    // own, with no batch (Harel, 2026-12-25).
    if (!load.batch && stage === "readyToFab") {
      const p = optimistic.find((x) => x.id === load.ids[0]);
      const m = p && batchMachine(p);
      if (!p || !m || !stockOf(p)) {
        setError(p && m ? `${partTitle(p)} has no material: give it one before it goes into a batch.` : "Give the part a machine before it goes into a batch.");
        return;
      }
      run(async () => {
        const r = await createFabBatch(robotId, load.ids, m);
        if (!r.error) didMove(load.ids);
        return r;
      });
      return;
    }
    if (load.from !== stage) save(load.ids, atProcess(status));
  };

  // Still in QA, and nobody said where: the ones just moved.
  const toDrawer = optimistic.filter((p) => askDrawer.includes(p.id) && homeOf(p) === "qa" && p.keptIn !== "qa");
  const drawers = [...new Set(toDrawer.map((p) => p.systemName))].map((name) => ({ name, count: toDrawer.filter((p) => p.systemName === name).length }));

  const toPostBox = optimistic.filter((p) => askDrawer.includes(p.id) && homeOf(p) === "pp" && p.keptIn !== "pp");
  const toMachining = optimistic.filter((p) => askDrawer.includes(p.id) && homeOf(p) === "machining" && p.keptIn !== "machining");
  const askPlace = drawers.length ? ("qa" as const) : toPostBox.length ? ("pp" as const) : toMachining.length ? ("machining" as const) : null;
  // One question at a time: answering for these leaves the other's.
  const placeAsked = askPlace === "qa" ? toDrawer : askPlace === "pp" ? toPostBox : toMachining;
  const donePlace = () => setAskDrawer((a) => a.filter((id) => !placeAsked.some((p) => p.id === id)));

  return (
    <BomProvider value={bom}>
      <div className={`space-y-6 ${fab ? "hold-area" : ""}`} ref={boxRef}>
        <div className="flex items-end justify-between gap-3">
          <FabHeading robotName={robotName} />
          <div className="shrink-0">
            <Segmented
              label="Shop Fab mode"
              value={mode}
              onChange={setMode}
              options={[
                { value: "work", label: "Work" },
                { value: "plan", label: "Plan" },
              ]}
            />
          </div>
        </div>
        {planning && <FabUpdates parts={optimistic} notices={updates} />}
        {doneParts.length > 0 && (
          <DoneWindow key={done!.ids.join()} parts={doneParts} offcut={doneSheet} onConfirm={confirmDone} onUndo={done!.was.length ? () => (putBack(done!.was), setDone(null)) : undefined} onClose={() => setDone(null)} />
        )}
        {askPlace && !doneParts.length && (
          <QaDrawerWindow
            key={askPlace}
            systems={askPlace === "qa" ? drawers : null}
            box={askPlace === "machining" ? "machining" : "pp"}
            onClose={donePlace}
            onYes={() => {
              save(placeAsked.map((p) => p.id), { keptIn: askPlace }, false);
              donePlace();
            }}
          />
        )}
        {stockAsk && stockBatch?.stock && !doneParts.length && !askPlace && (
          <BatchStockWindow
            key={`${stockAsk.id}:${stockAsk.ask}`}
            batch={stockBatch}
            ask={stockAsk.ask}
            info={stockBatch.stock}
            machines={batches}
            members={stockBatch.members}
            onAnother={() => setAsked({ id: stockAsk.id, ask: "another" })}
            onClose={closeStock}
          />
        )}
        {starting && <BeforeStart key={starting.ids.join()} partIds={starting.ids} auto={starting.auto} onClose={doneStarting} />}
        {suggesting && (
          <SuggestBatches robotId={robotId} loose={loose} parts={optimistic} batches={batches} needs={needs} machine={machine} memberNames={memberNames} buildNames={buildNames} saveFor={saveFor} onClose={() => setSuggesting(false)} />
        )}
        {error && <Notice tone="error">Couldn&apos;t save: {error}</Notice>}
        <SearchStrip />
        {!planning && (
          <WorkView
            robotId={robotId}
            jobs={shownJobs}
            everyJob={jobs}
            me={me}
            machines={myMachines}
            picked={machine}
            given={given}
            all={searchParams.get("show") === "all"}
            material={rawMat}
            card={workCard}
            arrived={arrived}
            questionOf={(id) => sheets.get(id)?.question ?? null}
            onAskSheet={(id, ask) => setAsked({ id, ask })}
            save={save}
            onMoved={didMove}
            onAskQa={askDone}
            onStart={beforeStart}
            onUndo={undoSent}
            finished={finished}
            boxes={boxes}
            only={only}
          />
        )}
        {planning && <>
        <div className="flex flex-wrap items-stretch gap-2">
          {boxes}
          <MachineBox href={machineHref(null)} name="All machines" count={counts.total} active={!machine && !show} className="hidden sm:flex" />
          {machinesWithParts.map((m) => (
            <MachineBox key={m.id} href={machineHref(m.id)} name={m.name} count={counts.byMachine.get(m.id)!} active={machine === m.id} className="hidden sm:flex" />
          ))}
          <MobileMachines
            total={counts.total}
            machines={machinesWithParts.map((m) => ({ id: m.id, name: m.name, count: counts.byMachine.get(m.id)! }))}
            active={machine ? (getMachine(machine)?.name ?? machine) : null}
            activeId={machine ?? null}
            href={machineHref}
          />
          {!show && <>
          <MaterialFilters counts={counts.byMaterial} active={mat} />
          <div className="ml-auto self-center">
            <Segmented
              label="Shop Fab view"
              value={layout}
              onChange={setLayout}
              options={[
                { value: "cards", label: "Cards" },
                { value: "list", label: "List" },
              ]}
            />
          </div>
          {work && <div className="flex items-center gap-2 self-center"><button
            onClick={() => startFab(!fab)}
            aria-pressed={fab}
            className={`press rounded-xl px-7 py-3 text-lg font-bold shadow-lg transition-colors ${
              fab ? "border border-line-strong bg-surface text-fg" : "bg-amber-400 text-slate-950 shadow-amber-400/40 hover:bg-amber-300"
            }`}
          >
            {fab ? "Cancel" : "＋ Batch"}
          </button>
          {!fab && loose.length > 1 && (
            <button type="button" onClick={() => setSuggesting(true)} className="btn min-h-11 px-4 font-semibold active:scale-[0.98]">
              Suggest batches
            </button>
          )}
          </div>}
          </>}
        </div>
        {only}
        {!show && <>

        <Section id="fab-released" layout={layout} title="Released" count={view.ready.length} action={pickAll(view.ready)} empty={nothing("No parts are waiting to be made.")} onDropParts={fab || !work ? undefined : drop("ready")}>
          {view.ready.map((p) => card(p))}
        </Section>
        <Section layout={layout}
          title="Batched"
          count={view.batches.readyToFab.length}
          empty={nothing("Drag a Released part here, or use ＋ Batch, to make a batch.")}
          onDropParts={fab || !work ? undefined : drop("readyToFab")}
        >
          {view.batches.readyToFab.map(batchCard)}
        </Section>
        <Section layout={layout}
          title="In process"
          count={view.batches.inProcess.length + view.inProcess.length}
          action={pickAll(view.inProcess)}
          empty={nothing("Nothing is being made right now.")}
          onDropParts={fab || !work ? undefined : drop("inProcess")}
        >
          {view.batches.inProcess.map(batchCard)}
          {view.inProcess.map((p) => card(p))}
        </Section>
        <Section layout={layout}
          title="Finished"
          count={view.batches.finished.length + view.finished.length + earlierCount}
          empty={nothing("Parts land here once all of them are made.")}
          onDropParts={fab || !work ? undefined : drop("finished")}
        >
          {view.batches.finished.map(batchCard)}
          {view.finished.map((p) => card(p))}
          {earlierCount > 0 && (
            <button
              type="button"
              onClick={() => setShowEarlier((o) => !o)}
              aria-expanded={showEarlier}
              style={{ gridColumn: "1 / -1" }}
              className="press flex min-h-9 w-full items-center gap-2 text-left text-sm font-semibold text-fg-2 hover:text-fg active:scale-[0.98]"
            >
              <Chevron open={showEarlier} small />
              <span className="tabular-nums">{`Earlier · ${earlierCount}`}</span>
              {!view.batches.finished.length && !view.finished.length && <span className="font-normal text-subtle">Nothing finished this week yet.</span>}
              <span className="h-px flex-1 bg-line" />
            </button>
          )}
          {showEarlier && view.earlier.batches.map(batchCard)}
          {showEarlier && view.earlier.parts.map((p) => card(p))}
        </Section>
        {machine && view.other.length > 0 && (
          <Section layout={layout} title={`Other parts on ${getMachine(machine)?.name ?? "this machine"}`} count={view.other.length} small defaultOpen={false}>
            {view.other.map((p) => card(p))}
          </Section>
        )}
        </>}
        </>}

        {fab && (
          <div className="sticky bottom-3 z-30 rounded-xl border border-line-strong bg-surface/95 p-3 shadow-lg backdrop-blur">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold tabular-nums">{selected.size} selected</span>
              {/* On a phone only until something is picked: the bar covered a quarter of the parts. */}
              <span className={`text-subtle ${picked.length ? "max-sm:hidden" : ""}`}>
                {!picked.length ? "Tap cards to add them to the batch." : targetBatch ? "Only parts of the batch's stock at its machine can join." : "Parts with a material at the same machine can join; each stock gets its own batch."}
              </span>
              <span className="ml-auto" />
              {targetOptions.length > 0 && <select
                className="input w-auto max-w-full py-1"
                value={targetBatch?.id ?? ""}
                onChange={(e) => setTarget(e.target.value)}
                aria-label="Batch to add to"
              >
                <option value="">New batch</option>
                {targetOptions.map((b) => (
                  <option key={b.id} value={b.id}>
                    {batchLabel(b)}
                  </option>
                ))}
              </select>}
              {targetBatch ? (
                targetBatch.machine && <span className="rounded-full bg-raised px-2.5 py-1 text-xs font-semibold">{getMachine(targetBatch.machine)?.name}</span>
              ) : machine ? (
                <span className="rounded-full bg-raised px-2.5 py-1 text-xs font-semibold">{getMachine(machine)?.name}</span>
              ) : (
                selected.size > 0 && (
                  <select
                    className="input w-auto max-w-full py-1"
                    value={fabMachine ?? ""}
                    onChange={(e) => setPickedMachine(e.target.value)}
                    aria-label="Machine for this batch"
                  >
                    {sharedMachines.length === 0 && <option value="">No shared machine</option>}
                    {sharedMachines.map((m) => (
                      <option key={m} value={m}>
                        {getMachine(m)?.name ?? m}
                      </option>
                    ))}
                  </select>
                )
              )}
              {!targetBatch && (
                <>
                  <select className="input w-auto max-w-full py-1" value={forWhom} onChange={(e) => setForWhom(e.target.value)} aria-label="Who the batch is for">
                    <option value="">For nobody yet</option>
                    <MakerOptions buildNames={buildNames} memberNames={memberNames} />
                  </select>
                  <select className="input w-auto max-w-full py-1" value={newPriority} onChange={(e) => setNewPriority(e.target.value as Priority)} aria-label="Priority of the new batch">
                    <option value="normal">No priority</option>
                    {BATCH_PRIORITIES.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <button
                className="btn-primary active:scale-[0.98]"
                disabled={pending || selected.size === 0 || (!targetBatch && !fabMachine)}
                onClick={submitFab}
              >
                {targetBatch ? "✓ Add to batch" : "✓ Create batch"}
              </button>
              <button className="btn active:scale-[0.98]" onClick={() => setSelected(new Set())} disabled={selected.size === 0}>
                Clear
              </button>
            </div>
          </div>
        )}
      </div>
    </BomProvider>
  );
}

// The machine picked in the URL (?machine=). Read on the client so switching machines doesn't
// reload the page: the boxes and the sidebar change only the URL (ShallowLink).
function useFabMachine() {
  const id = useSearchParams().get("machine");
  return id && getMachine(id) ? id : undefined;
}

function FabHeading({ robotName }: { robotName: string }) {
  const machine = useFabMachine();
  return (
    <div className="min-w-0">
      <div translate="no" className="text-xs font-semibold tracking-wide text-subtle uppercase">{robotName}</div>
      <h1 className="display text-3xl text-accent">Shop Fab{machine && ` · ${getMachine(machine)!.name}`}</h1>
    </div>
  );
}

function Section({
  id,
  title,
  count,
  layout = "cards",
  action,
  empty,
  onDropParts,
  small = false,
  defaultOpen = true,
  children,
}: {
  id?: string;
  title: string;
  count: number;
  layout?: FabLayout;
  action?: React.ReactNode; // at the end of the title's line
  empty?: string;
  onDropParts?: (load: DragLoad) => void;
  small?: boolean; // a quieter section at the bottom, with smaller cards
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [over, setOver] = useState(false);
  const [open, setOpen] = useState(defaultOpen);
  const [openBatch, setOpenBatch] = useState<string | null>(null);
  const phone = usePhone();
  const dropProps = onDropParts && {
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      setOver(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
    },
    onDrop: (e: React.DragEvent) => {
      setOver(false);
      const raw = e.dataTransfer.getData(DRAG_TYPE);
      if (raw) {
        e.preventDefault();
        onDropParts(JSON.parse(raw) as DragLoad);
      }
    },
  };
  return (
    <section id={id} {...dropProps} className={`scroll-mt-28 -m-2 space-y-3 rounded-xl p-2 transition-colors ${over ? "bg-accent/5 ring-2 ring-accent/40" : ""}`}>
      <div className="flex items-center gap-3">
      {/* `action` is a button of its own, so it stands beside the title's, not in it. */}
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="press flex min-w-0 flex-1 items-center gap-3 text-left">
        <Chevron open={open} small={small} />
        <h2 className={small ? "text-base font-semibold text-fg-2" : "display text-2xl font-bold"}>{title}</h2>
        <span className={`rounded-full bg-raised font-bold text-fg-2 tabular-nums ${small ? "px-2 py-0.5 text-xs" : "px-2.5 py-0.5 text-sm"}`}>{count}</span>
        <div className={`flex-1 ${small ? "h-px bg-line" : "h-0.5 bg-line-strong"}`} />
      </button>
      {action}
      </div>
      {!open ? null : count === 0 && empty ? (
        <p className={`text-sm text-subtle ${onDropParts ? "rounded-lg border border-dashed border-line py-6 text-center" : ""}`}>{empty}</p>
      ) : (
        <OpenBatchContext.Provider value={{ id: openBatch, set: setOpenBatch }}>
          {layout === "list" ? (
            <div className="list-stack fab-grid"><Gradual>{children}</Gradual></div>
          ) : (
            <div className="card-grid fab-grid" style={{ "--card-min": small ? "150px" : phone ? "180px" /* two side by side, as in Work */ : "220px" } as React.CSSProperties}><Gradual>{children}</Gradual></div>
          )}
        </OpenBatchContext.Provider>
      )}
    </section>
  );
}
