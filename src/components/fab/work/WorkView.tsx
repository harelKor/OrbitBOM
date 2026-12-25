"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useOptimistic, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { finishFabParts, startFabJob, takeFabParts, type JobResult } from "@/app/(app)/robots/[robotId]/fab/job-actions";
import { BomProvider, type InventoryName } from "@/components/bom/BomContext";
import { wouldGoToQa } from "@/components/bom/MoveToQa";
import { partTitle, type CardPart } from "@/components/bom/types";
import { usePartSave } from "@/components/bom/usePartSave";
import { useSheetAsk } from "@/components/fab/useSheetAsk";
import { fabState, priorityColor, BATCH_PRIORITIES, POST_PROCESSING, type Batch } from "@/components/fab/fabModel";
import { SystemDrawerButton } from "@/components/map/SystemDrawerButton";
import { useCan } from "@/components/shell/ModeContext";
import { Dialog } from "@/components/Dialog";
import { fabOutdated } from "@/components/versions/FabChanged";
import { pushQuery } from "@/components/ui/CategoryBoxes";
import { CheckIcon } from "@/components/ui/CheckBadge";
import { Chevron } from "@/components/ui/Chevron";
import { Icon } from "@/components/ui/Icon";
import { ScrollRow } from "@/components/ui/ScrollRow";
import { toast } from "@/components/ui/Toaster";
import { useSame } from "@/components/ui/useSame";
import { useStoredChoice } from "@/components/ui/useStoredChoice";
import { MACHINES, machineName } from "@/config/machines";
import { countAt, FINISHED_STATUS } from "@/lib/fab";
import type { FinishTo } from "@/lib/fab/finish";
import { planPartUpdate, type PartChanges } from "@/lib/parts/changes";
import { safeAction } from "@/lib/safeAction";
import { computeStatus, statusQuantity } from "@/lib/status";
import { JobPage } from "./JobPage";
import { Tag, Thumbs } from "./parts";
import { comingTo, inPost, jobsOf, nextStop, notSetUp, placeOfPart, putAway, stuckFor, type Job, type Placed } from "./workModel";

// Shop Fab's Work view (plan/shop-fab-work.md): what a member at a machine needs, and nothing else.
// Pick a machine (the phone remembers it), see what's being made and what's next, open a job.
// Handing work out, batches and moving parts between sections stay in Plan (FabView).

const STATIONS = ["mine", "all", "post", ...MACHINES.map((m) => m.id)] as const;
type Station = (typeof STATIONS)[number];

// Where finished parts go, told once they're finished.
type Told = { to: FinishTo; parts: Placed[] };

export function WorkView({ parts, batches: sentBatches, robotId, inventory: sentInventory, isAdmin, me }: { parts: CardPart[]; batches: Batch[]; robotId: string; inventory: InventoryName[]; isAdmin: boolean; me: string }) {
  const work = useCan("work");
  const router = useRouter();
  const locked = useSame(useMemo(() => parts.map(fabState), [parts]));
  const batches = useSame(sentBatches);
  const inventory = useSame(sentInventory);
  const bom = useMemo(() => ({ inventory, isAdmin, robotId }), [inventory, isAdmin, robotId]);
  const [shown, addOptimistic] = useOptimistic(locked, (state, { id, changes }: { id: string; changes: PartChanges }) =>
    state.map((p) => (p.id === id ? { ...p, ...planPartUpdate(p, changes, "ui").set } : p)),
  );
  const [busy, startTransition] = useTransition();
  const [told, setTold] = useState<Told | null>(null);
  const savePart = usePartSave();
  // Which sheet a job takes, and the offcut that goes back (the same windows as Plan).
  const { sheets, didMove, setAsked, stockWindow } = useSheetAsk(batches, locked, work);
  const save = (id: string, changes: PartChanges) =>
    startTransition(async () => {
      addOptimistic({ id, changes });
      const r = await savePart([id], changes);
      if (r.error) toast(r.error, true);
      else didMove([id]);
    });
  // The last piece at a last machine is held there until Finish, which asks about Post Process.
  const count = (part: CardPart, n: number, delta: number) => {
    if (!delta) return;
    const changes = countAt(n, delta);
    const was = placeOfPart(part);
    const now = placeOfPart({ ...part, ...planPartUpdate(part, changes, "ui").set });
    // Its last piece here, and another machine is next: it leaves the job now, so say where it goes.
    if (was && now && now.machine !== was.machine) setTold({ to: "next", parts: [{ part, at: was }] });
    save(part.id, delta > 0 && wouldGoToQa(part, changes) ? { ...changes, qaHeld: true } : delta < 0 && part.qaHeld ? { ...changes, qaHeld: false } : changes);
  };

  const jobs = useMemo(() => jobsOf(shown, batches, me), [shown, batches, me]);
  const post = useMemo(() => inPost(shown), [shown]);
  const mine = jobs.filter((j) => j.mine);

  const query = useSearchParams();
  const [stored, remember] = useStoredChoice<Station>("orbit-fab-station", STATIONS, mine.length ? "mine" : "all");
  const asked = query.get("machine") ?? (query.get("mine") === "1" ? "mine" : query.get("post") === "1" ? "post" : null);
  const station: Station = (STATIONS as readonly string[]).includes(asked ?? "") ? (asked as Station) : stored;
  const isMachine = !["mine", "all", "post"].includes(station);
  const pick = (s: Station) => {
    remember(s);
    pushQuery({ job: null, machine: ["mine", "all", "post"].includes(s) ? null : s, mine: s === "mine" ? "1" : null, post: s === "post" ? "1" : null });
  };

  // The open job is in the address, so the phone's Back closes it.
  const openKey = query.get("job");
  const job = openKey ? (jobs.find((j) => j.key === openKey) ?? null) : null;
  const openBatch = openKey ? (batches.find((b) => b.id === openKey) ?? null) : null;
  const pushed = useRef(false);
  const list = useRef(0); // where the list was scrolled to
  const open = (key: string) => {
    list.current = window.scrollY;
    pushed.current = true;
    pushQuery({ job: key });
    window.scrollTo(0, 0);
  };
  const close = () => {
    if (pushed.current) window.history.back();
    else pushQuery({ job: null });
    pushed.current = false;
  };
  const isOpen = !!(job || openBatch);
  useEffect(() => {
    if (!isOpen && list.current) {
      window.scrollTo(0, list.current);
      list.current = 0;
    }
  }, [isOpen]);

  const [putting, setPutting] = useState(false);
  const run = (task: () => Promise<JobResult>, then?: (r: JobResult) => void) =>
    startTransition(async () => {
      const r = await safeAction(task);
      if (r.error) {
        toast(r.error, true);
        router.refresh(); // someone else was quicker: show what they did
      } else then?.(r);
    });

  const coming = isMachine ? comingTo(shown, station) : [];
  const at = station === "mine" ? mine : isMachine ? jobs.filter((j) => j.machine === station) : jobs;
  const making = at.filter((j) => j.state !== "todo");
  const next = at.filter((j) => j.state === "todo" && j.batch);
  const free = at.filter((j) => j.state === "todo" && !j.batch);
  const unset = notSetUp(shown);
  const chips: { id: Station; name: string; n: number }[] = [
    { id: "mine", name: "My jobs", n: mine.length },
    ...MACHINES.filter((m) => jobs.some((j) => j.machine === m.id) || comingTo(shown, m.id).length || station === m.id).map((m) => ({ id: m.id, name: m.name, n: jobs.filter((j) => j.machine === m.id).length })),
    ...(post.length || station === "post" ? [{ id: "post" as const, name: "Post Process", n: post.length }] : []),
    { id: "all", name: "All", n: jobs.length },
  ];
  const withMachine = !isMachine;
  // The picked machine's button is in view, also when the page opens on it.
  const chip = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // In braces: newer browsers answer scrollIntoView with a promise, which React refuses from an effect.
    chip.current?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [station, isOpen]);

  return (
    <BomProvider value={bom}>
      <div className={isOpen ? "lg:grid lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start lg:gap-6" : ""}>
        <div className={`min-w-0 space-y-5 ${isOpen ? "max-lg:hidden" : ""}`}>
          <ScrollRow className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
            {chips.map((c) => (
              <button
                key={c.id}
                ref={station === c.id ? chip : undefined}
                type="button"
                onClick={() => pick(c.id)}
                aria-pressed={station === c.id}
                className={`press flex min-h-12 shrink-0 items-center gap-2 rounded-full border-2 px-4 text-base font-bold whitespace-nowrap active:scale-[0.98] ${station === c.id ? "border-accent bg-accent text-white" : "border-line-strong bg-surface text-fg"}`}
              >
                {c.name}
                <span className={`font-mono tabular-nums ${station === c.id ? "text-white" : "text-muted"}`}>{c.n}</span>
              </button>
            ))}
          </ScrollRow>

          {station === "post" ? (
            <PostList list={post} work={work} save={save} />
          ) : (
            <>
              <JobList title="Being made" jobs={making} open={open} current={openKey} withMachine={withMachine} />
              <JobList title="Up next" jobs={next} open={open} current={openKey} withMachine={withMachine} />
              <JobList title="Free to take" jobs={free} open={open} current={openKey} withMachine={withMachine} />
              {!at.length && (
                <p className="rounded-2xl border border-dashed border-line-strong px-4 py-8 text-center text-base text-muted">
                  {station === "mine" ? "No jobs in your name. Pick your machine above to see what's next." : isMachine ? `Nothing to make at ${machineName(station)} right now.` : "Nothing is waiting to be made."}
                </p>
              )}
              {coming.length > 0 && (
                <Fold title="On the way here" count={coming.length}>
                  <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
                    {coming.map((c) => (
                      <li key={c.part.id} className="flex items-center gap-3 px-3 py-2">
                        <Thumbs parts={[c.part]} className="h-11 w-11" />
                        <span translate="no" dir="auto" className="min-w-0 flex-1 truncate text-sm font-semibold">
                          {partTitle(c.part)}
                        </span>
                        <span className="shrink-0 text-sm text-muted">{c.qa ? "Waiting for QA" : `At ${machineName(c.from)}`}</span>
                      </li>
                    ))}
                  </ul>
                </Fold>
              )}
              {unset.length > 0 && !isMachine && (
                <p className="text-sm text-muted">{unset.length === 1 ? "1 released part has no machine or material yet. Set it up in Plan." : `${unset.length} released parts have no machine or material yet. Set them up in Plan.`}</p>
              )}
            </>
          )}
          <button type="button" onClick={() => setPutting(true)} className="btn min-h-12 w-full justify-center text-base sm:w-auto">
            <Icon name="box" className="h-5 w-5" />
            End of day: put parts away
          </button>
        </div>

        {isOpen && (
          <JobPage
            key={openKey}
            job={job}
            batch={openBatch}
            gone={openBatch ? shown.filter((p) => p.groups.some((g) => g.id === openBatch.id) && !job?.parts.some((x) => x.part.id === p.id)) : []}
            me={me}
            busy={busy}
            onBack={close}
            count={count}
            save={save}
            onTake={(ids) =>
              job &&
              run(
                () => takeFabParts(robotId, ids, job.machine),
                (r) => {
                  didMove(ids);
                  // The parts are a batch now, in your name: stay on it, and Back still leads to the list.
                  if (r.groupId) {
                    const url = new URL(window.location.href);
                    url.searchParams.set("job", r.groupId);
                    window.history.replaceState(null, "", url.pathname + url.search);
                  }
                },
              )
            }
            question={openBatch && sheets.get(openBatch.id)?.question}
            onAsk={(ask) => openBatch && setAsked({ id: openBatch.id, ask })}
            onStart={(takeOver) =>
              openBatch &&
              run(
                () => startFabJob(openBatch.id, takeOver),
                () => didMove(job?.parts.map((x) => x.part.id) ?? []),
              )
            }
            onFinish={(to) => {
              if (!job) return;
              const done = job.parts;
              run(
                () => finishFabParts(robotId, done.map((x) => x.part.id), job.machine, to),
                () => {
                  didMove(done.map((x) => x.part.id));
                  setTold({ to, parts: done });
                  close();
                },
              );
            }}
          />
        )}
      </div>

      {/* Where the parts go first, then the sheet they were cut from. */}
      {told ? <WhereTo told={told} onClose={() => setTold(null)} /> : stockWindow}
      {putting && <PutAwayWindow parts={shown} onClose={() => setPutting(false)} />}
    </BomProvider>
  );
}

function JobList({ title, jobs, open, current, withMachine }: { title: string; jobs: Job[]; open: (key: string) => void; current: string | null; withMachine: boolean }) {
  if (!jobs.length) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold text-fg">{title}</h2>
      <ul className={`grid grid-cols-1 gap-2 ${current ? "" : "md:grid-cols-2 2xl:grid-cols-3"}`}>
        {jobs.map((j) => (
          <JobRow key={j.key} job={j} onOpen={() => open(j.key)} current={current === j.key} withMachine={withMachine} />
        ))}
      </ul>
    </section>
  );
}

const never = () => () => {};
const dayNow = () => Math.floor(Date.now() / 86_400_000) * 86_400_000;

function JobRow({ job, onOpen, current, withMachine }: { job: Job; onOpen: () => void; current: boolean; withMachine: boolean }) {
  const list = job.parts.map((x) => x.part);
  const priority = job.batch && BATCH_PRIORITIES.find((p) => p.value === job.batch!.priority);
  const again = list.some((p) => computeStatus(p) === "Reproduction");
  const fix = list.some((p) => computeStatus(p) === "Secondary Production");
  const names = list.map(partTitle);
  const today = useSyncExternalStore(never, dayNow, () => 0); // 0 on the server, so hydration matches
  const waited = today ? stuckFor(job, today) : 0;
  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={onOpen}
        aria-current={current || undefined}
        className={`press flex w-full items-center gap-3 rounded-2xl border bg-surface p-3 text-left active:scale-[0.99] ${current ? "border-accent ring-2 ring-accent" : job.mine ? "border-sky-500 ring-1 ring-sky-500" : "border-line-strong"}`}
      >
        <Thumbs parts={list} className="h-16 w-16" />
        <span className="min-w-0 flex-1 space-y-1">
          <span translate="no" dir="auto" className="line-clamp-2 text-base leading-snug font-bold text-fg">
            {names.length > 2 ? `${names.slice(0, 2).join(", ")} +${names.length - 2}` : names.join(", ")}
          </span>
          <span className="block truncate text-sm text-muted">
            {withMachine && <span className="font-semibold text-fg-2">{machineName(job.machine)}</span>}
            {withMachine && " · "}
            <span translate="no">{job.material ?? "—"}</span>
          </span>
          {(job.mine || job.maker || priority || again || fix || waited || list.some(fabOutdated)) && (
            <span className="flex flex-wrap gap-1">
              {job.mine ? <Tag tone="mine">You</Tag> : job.maker && <Tag data>{job.maker}</Tag>}
              {priority && (
                <span className="rounded-full px-2 py-0.5 text-xs font-bold text-white" style={{ backgroundColor: priorityColor(job.batch!.priority) }}>
                  {priority.label}
                </span>
              )}
              {waited > 0 && <Tag tone="orange">{`Waiting ${waited} days`}</Tag>}
              {again && <Tag tone="red">Make again</Tag>}
              {fix && <Tag tone="orange">Fix</Tag>}
              {list.some(fabOutdated) && <Tag tone="red">Changed</Tag>}
            </span>
          )}
        </span>
        <span className="shrink-0 text-right">
          <span className="block font-mono text-lg font-bold text-fg tabular-nums">{job.state === "todo" ? `×${job.full}` : `${job.made}/${job.full}`}</span>
        </span>
        <Icon name="chevron" className="h-5 w-5 shrink-0 text-subtle" />
      </button>
    </li>
  );
}

// Post Processing: no job to open, just the parts, each checked off once it's clean.
function PostList({ list, work, save }: { list: Placed[]; work: boolean; save: (id: string, changes: PartChanges) => void }) {
  if (!list.length) return <p className="rounded-2xl border border-dashed border-line-strong px-4 py-8 text-center text-base text-muted">No parts are waiting for post-processing.</p>;
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold text-fg">To clean up</h2>
      <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {list.map(({ part, at }) => {
          const next = nextStop({ part, at });
          return (
            <li key={part.id} className="flex items-center gap-3 rounded-2xl border border-line-strong bg-surface p-3">
              <Thumbs parts={[part]} className="h-16 w-16" />
              <span className="min-w-0 flex-1">
                <span translate="no" dir="auto" className="block text-base leading-snug font-bold break-words">
                  {partTitle(part)}
                </span>
                <span translate="no" className="block text-sm text-muted">
                  {part.systemName}
                </span>
                <span className="block text-sm text-muted">{next && !next.qa ? `Then ${machineName(next.machine)}` : "Then QA"}</span>
              </span>
              <span className="font-mono text-lg font-bold tabular-nums">{`×${at.full}`}</span>
              {work && (
                <button type="button" onClick={() => {
                    save(part.id, { status: FINISHED_STATUS, add: { postDone: Math.min(statusQuantity(part), 1000) } });
                    toast(next && !next.qa ? `Clean. ${machineName(next.machine)} is next.` : "Clean. Ready for QA.");
                  }} aria-label={`${partTitle(part)} is clean`} title={`Done: out of ${POST_PROCESSING}`} className="press flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-white active:scale-[0.96]">
                  <CheckIcon className="h-8 w-8" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Fold({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="space-y-2">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="press flex min-h-11 w-full items-center gap-2 text-left text-base font-bold text-fg-2">
        <Chevron open={open} small />
        {title}
        <span className="font-mono text-muted tabular-nums">{count}</span>
      </button>
      {open && children}
    </section>
  );
}

// After Finish: where to put them. The boxes and drawers are the shop's own (Harel, 2026-12-23).
function WhereTo({ told, onClose }: { told: Told; onClose: () => void }) {
  const on = told.to === "next" ? told.parts.filter((x) => nextStop(x) && !nextStop(x)!.qa) : [];
  const qa = told.to === "next" ? told.parts.filter((x) => !on.includes(x)) : [];
  const systems = [...new Map(qa.map((x) => [x.part.systemId, x.part.systemName])).entries()];
  const machines = [...new Set(on.map((x) => nextStop(x)!.machine))];
  const names = (list: Placed[]) => list.map((x) => partTitle(x.part)).join(", ");
  return (
    <Dialog open onClose={onClose} title="Finished. Put them here" sheet>
      <div className="space-y-3">
        {told.to === "post" && <Spot title="Post Process box" names={names(told.parts)} />}
        {systems.map(([id, name]) => (
          <Spot key={id} title="Ready for QA drawer" system={name} names={names(qa.filter((x) => x.part.systemId === id))} button={<SystemDrawerButton systemId={id} status="Ready for QA" className={MAP_BTN} />} />
        ))}
        {machines.map((m) => (
          <Spot key={m} title="In Process box" note={`${machineName(m)} is next`} names={names(on.filter((x) => nextStop(x)!.machine === m))} />
        ))}
        <button type="button" onClick={onClose} className="btn-primary min-h-12 w-full justify-center text-base">
          Done
        </button>
      </div>
    </Dialog>
  );
}

const MAP_BTN = "press flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-accent text-accent dark:text-fg";
function Spot({ title, system, note, names, button }: { title: string; system?: string; note?: string; names: string; button?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-line-strong p-3">
      <div className="min-w-0 flex-1">
        {system && (
          <p translate="no" className="text-sm font-semibold text-muted">
            {system}
          </p>
        )}
        <p className="text-lg leading-tight font-bold">{title}</p>
        {note && <p className="text-sm font-semibold text-muted">{note}</p>}
        <p translate="no" dir="auto" className="mt-0.5 text-sm break-words text-muted">
          {names}
        </p>
      </div>
      {button}
    </div>
  );
}

// The end of a workday: nothing stays in the boxes, each part goes to its system's drawer.
function PutAwayWindow({ parts, onClose }: { parts: CardPart[]; onClose: () => void }) {
  const list = putAway(parts);
  const [done, setDone] = useState<Set<string>>(() => new Set());
  return (
    <Dialog open onClose={onClose} title="Put parts away" sheet>
      {!list.length ? (
        <p className="text-base text-muted">Nothing is half made. The boxes should be empty.</p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted">Everything started and not finished goes from the boxes to its system&apos;s In Process drawer. Tick each one as you go.</p>
          {list.map((s) => (
            <section key={s.systemId}>
              <h3 className="mb-1 flex items-center gap-2 text-base font-bold">
                <span translate="no" className="min-w-0 flex-1 truncate">
                  {s.systemName}
                </span>
                <SystemDrawerButton systemId={s.systemId} status="In Process 1" className={MAP_BTN} />
              </h3>
              <ul className="divide-y divide-line rounded-2xl border border-line">
                {s.parts.map(({ part, at }) => (
                  <li key={part.id}>
                    <label className="flex min-h-14 cursor-pointer items-center gap-3 px-3 py-1.5">
                      <input
                        type="checkbox"
                        checked={done.has(part.id)}
                        onChange={() =>
                          setDone((d) => {
                            const next = new Set(d);
                            if (!next.delete(part.id)) next.add(part.id);
                            return next;
                          })
                        }
                        className="h-6 w-6 shrink-0"
                      />
                      <Thumbs parts={[part]} className="h-11 w-11" />
                      <span translate="no" dir="auto" className={`min-w-0 flex-1 text-sm font-semibold break-words ${done.has(part.id) ? "text-subtle line-through" : ""}`}>
                        {partTitle(part)}
                      </span>
                      {at.state === "qa" && <Tag>Ready for QA drawer</Tag>}
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Dialog>
  );
}
