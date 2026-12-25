"use client";

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { approveAssemblySteps, deleteAssemblyStep, renameAssemblySub, reorderAssemblySteps, tickAssemblyStep } from "@/app/(app)/robots/[robotId]/assembly/actions";
import type { SceneTools, ViewerModel } from "@/components/dashboard/ModelCanvas";
import { Dialog } from "@/components/Dialog";
import { useLang } from "@/components/shell/Hebrew";
import { Icon } from "@/components/ui/Icon";
import { LocalTime } from "@/components/ui/LocalTime";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { holds, itemKey } from "@/lib/assembly/copies";
import { placeKey, subColor, systemColor, type Place } from "@/lib/assembly/groups";
import { say } from "@/lib/assembly/guide";
import type { Readiness, Target } from "@/lib/assembly/ready";
import { childOf, standsFor, stepKeys, stepTitle, wholeKeys, type Book } from "@/lib/assembly/view";
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
import { safeAction } from "@/lib/safeAction";
import { MissingWindow } from "./MissingWindow";
import { PartsWindow, partsOf, robotProgress } from "./PartsWindow";
import { Progress } from "./Progress";
import { ReadyLine, ReadySummary } from "./ReadyLine";
import { Player, usePictures } from "./ShotStage";
import { StepPicture } from "./StepPicture";
import { lostParts, StepSide } from "./StepSide";
import type { EditorTarget } from "./StepEditor";
import { useFillStills, useStills } from "./stills";
import { useStepView } from "./stepView";

// These bring the shop map, or are only for some.
const KitList = lazy(() => import("./KitList").then((m) => ({ default: m.KitList })));
const StepEditor = lazy(() => import("./StepEditor").then((m) => ({ default: m.StepEditor })));
const BuildMode = lazy(() => import("./BuildMode").then((m) => ({ default: m.BuildMode })));

const WHOLE = "whole";

// The robot's, a system's or a sub-assembly's steps, one at a time with the list beside it (plan/
// assembly-steps.md, Harel 2026-12-25; they were slides down the page). First the whole view, then
// each step: its pictures big, what goes with them beside, the same way round every time.
export function Steps({
  robotId,
  robotName,
  book,
  data,
  ready,
  place,
  model,
  onReload,
  canEdit,
  canTick,
  onOpen,
  jump,
  building,
  onBuild,
  overview,
  branches,
}: {
  robotId: string;
  robotName: string;
  book: Book;
  data: AssemblyData;
  ready: Readiness; // what can be built now, and what the rest waits for
  place: Place;
  model: ViewerModel | null | undefined;
  onReload?: () => void; // set when the model couldn't be fetched
  canEdit: boolean;
  canTick: boolean;
  onOpen: (p: Place | null, stepId?: string) => void;
  jump: { key: string; n: number } | null; // a part tapped in the whole view: go to its next step
  building: boolean;
  onBuild: (on: boolean) => void;
  overview: React.ReactNode; // the place's 3D as a whole
  branches: React.ReactNode;
}) {
  const lang = useLang();
  const list = useMemo(() => book.steps(place), [book, place]);
  const sys = place.systemId ? book.systems.find((s) => s.id === place.systemId) : undefined;
  const title = sys ? (place.sub ? book.subName(sys.id, place.sub) : sys.name) : robotName;
  // What this column's steps can stand for: the robot's systems, a system's sub-assemblies.
  const children = !sys
    ? book.systems.map((s, i) => ({ id: s.id, name: s.name, color: systemColor(i), place: { systemId: s.id, sub: null } as Place }))
    : place.sub
      ? []
      : sys.subs.map((x) => ({ id: x.code, name: x.name, color: subColor(x.code), place: { systemId: sys.id, sub: x.code } as Place }));
  const placed = new Set(list.flatMap((s) => (s.kind === "system" && s.systemRef ? [s.systemRef] : s.kind === "sub" && s.subRef ? [s.subRef] : [])));
  const unplaced = children.filter((c) => !placed.has(c.id));
  // What "+ … here" makes besides a plain step: a new sub-assembly in a system's column, a step for
  // a system not placed yet in the robot's (Harel, 2026-12-20: sub-assemblies are made as steps).
  const branchKind: EditorTarget["kind"] | null = place.sub ? null : sys ? "sub" : unplaced.length ? "system" : null;
  const branchLabel = branchKind === "sub" ? "Sub-assembly" : "System";

  // Ticks shown at once, before the server answers.
  // Claude's drafts (Harel, 2026-12-25): only CAD's page holds them, and each is approved here or deleted.
  const drafts = list.filter((s) => s.draft);
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const isDone = (s: AssemblyStep) => (innerSteps(book, s) ? book.done(s) : (ticks[s.id] ?? !!s.tick));
  const tick = async (s: AssemblyStep, done: boolean) => {
    setTicks((t) => ({ ...t, [s.id]: done }));
    const r = await safeAction(() => tickAssemblyStep(robotId, s.id, done));
    if (r.error) {
      setTicks((t) => ({ ...t, [s.id]: !done }));
      toast(r.error, true);
      return;
    }
    // Its parts went into the robot with it, or came out (lib/assembly/stepRobot.ts).
    const n = r.parts ?? 0;
    const said = n ? (done ? `${n} part${n === 1 ? "" : "s"} now in the robot` : `${n} part${n === 1 ? "" : "s"} taken out of the robot`) : "";
    const left = r.left ? `${r.left} part${r.left === 1 ? "" : "s"} not in stock yet, not counted` : "";
    if (said || left) toast([said, left].filter(Boolean).join(" · "));
  };

  const [sel, setSel] = useState<string>(WHOLE);
  const [shotAt, setShotAt] = useState(0);
  const at = list.findIndex((s) => s.id === sel);
  const step = at < 0 ? null : list[at];
  const top = useRef<HTMLDivElement>(null);
  // The address keeps the step (#step-<id>), so a reload or a sent link opens it.
  const show = useCallback((id: string) => {
    setSel(id);
    setShotAt(0);
    const { pathname, search } = window.location;
    window.history.replaceState(null, "", `${pathname}${search}${id === WHOLE ? "" : `#step-${id}`}`);
    // The step's top in view: on a phone Next is at its bottom.
    requestAnimationFrame(() => {
      const el = top.current;
      if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" });
    });
  }, []);
  // A column's drafts with those of the sub-assemblies it opens.
  const draftIds = list.flatMap((s) => [...(s.draft ? [s.id] : []), ...(s.kind === "sub" && s.systemId && s.subRef ? book.steps({ systemId: s.systemId, sub: s.subRef }).flatMap((x) => (x.draft ? [x.id] : [])) : [])]);
  const [approving, setApproving] = useState(false);
  const approve = async (ids: string[], next?: string) => {
    setApproving(true);
    const r = await safeAction(() => approveAssemblySteps(robotId, ids));
    setApproving(false);
    if (r.error) toast(r.error, true);
    else if (next) show(next);
  };
  const approveAll = async () => {
    const n = draftIds.length;
    if (await askConfirm({ title: n === 1 ? "Approve the draft?" : `Approve all ${n} drafts?`, body: "Everyone sees them after this. Look at each one first.", confirm: "Approve" })) await approve(draftIds);
  };

  // A link to one step, once the page is there.
  useEffect(() => {
    const id = location.hash.match(/^#step-([0-9a-f-]{36})$/)?.[1];
    if (!id) return;
    const t = setTimeout(() => setSel(id), 0);
    return () => clearTimeout(t);
  }, []);
  // The step shown, in view in the list.
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    row.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [sel]);

  // The part's next step here: the first not done that has it, else the first that has it. A part
  // of a system or sub-assembly no step here uses opens that system or sub-assembly.
  const jumped = useRef(jump?.n ?? 0);
  useEffect(() => {
    if (!jump || jump.n === jumped.current) return;
    jumped.current = jump.n;
    const has = list.filter((s) => wholeKeys(book, s).some((i) => holds(i, jump.key)));
    const target = has.find((s) => !isDone(s)) ?? has[0];
    if (!target) {
      const child = childOf(book, place, jump.key);
      if (child) return onOpen(child);
      const name = data.parts.find((p) => p.key === itemKey(jump.key))?.name ?? "That part";
      return toast(`${name} isn't in a step here yet.`);
    }
    const t = setTimeout(() => show(target.id), 0);
    return () => clearTimeout(t);
  });
  // A step named in the summary: here, or in a place under this one.
  const goTo = (p: Place, id: string) => (placeKey(p) === placeKey(place) ? show(id) : onOpen(p, id));

  const [editing, setEditing] = useState(false);
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const move = async (i: number, by: number) => {
    const ids = list.map((s) => s.id);
    const j = i + by;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    const r = await safeAction(() => reorderAssemblySteps(robotId, place.systemId, place.sub, ids));
    // The action's reply already carries the page drawn again (it revalidates).
    if (r.error) toast(r.error, true);
  };
  const remove = async (s: AssemblyStep) => {
    // A sub-assembly step is the sub-assembly: it goes with its steps (Harel, 2026-12-20).
    const n = s.kind === "sub" ? innerSteps(book, s) : 0;
    // Kept in Settings → Recently deleted for 30 days, stills and all (2026-12-21).
    const body =
      s.kind === "sub"
        ? `This deletes the sub-assembly${n ? (n === 1 ? " and its step" : ` and its ${n} steps`) : ""}; its parts go back to the system. It stays in Settings → Recently deleted for 30 days.`
        : "It stays in Settings → Recently deleted for 30 days.";
    if (!(await askConfirm({ title: `Delete ${s.kind === "sub" ? "sub-assembly" : "step"} "${stepTitle(book, s) || "Step"}"?`, body, confirm: "Delete", danger: true }))) return;
    const r = await safeAction(() => deleteAssemblyStep(robotId, s.id));
    if (r.error) toast(r.error, true);
    else show(list[list.indexOf(s) + 1]?.id ?? list[list.indexOf(s) - 1]?.id ?? WHOLE);
  };
  // The sub-assembly's name, asked in an Orbit window (not the browser's prompt(): Q7, 2026-12-21).
  const [naming, setNaming] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const rename = async () => {
    const { sub, systemId } = place;
    const name = naming?.trim();
    if (!sub || !systemId || !name) return;
    setSavingName(true);
    const r = await safeAction(() => renameAssemblySub(robotId, systemId, sub, name));
    setSavingName(false);
    if (r.error) toast(r.error, true);
    else setNaming(null);
  };

  const [missingOf, setMissingOf] = useState<Target | null>(null);
  const [kitOf, setKitOf] = useState<Target | null>(null);
  const [partsOpen, setPartsOpen] = useState(false);
  const inRobot = useMemo(() => robotProgress(partsOf(book, data, place)), [book, data, place]);
  const live = list.length - drafts.length;
  const done = list.filter((s) => !s.draft && isDone(s)).length;
  const [pictures, setPictures] = usePictures();
  const [whole3D, setWhole3D] = useState(false); // the whole view's 3D, asked for on a pictures-only device

  return (
    <main className="min-w-0 space-y-3">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {place.sub && <span className="h-4 w-4 rounded" style={{ background: subColor(place.sub) }} />}
        <h1 translate="no" className="display min-w-0 truncate text-2xl text-accent">{title}</h1>
        {place.sub && sys && <span className="text-sm text-muted">in {sys.name}</span>}
        {!sys && <span className="text-sm text-muted">whole robot</span>}
        <Progress done={done} total={live} />
        <span className="flex-1" />
        {sys && ready.known && done < live + (live ? 0 : 1) && (
          <button className="btn h-9 px-3 text-sm" onClick={() => setKitOf({ place })}>
            <Icon name="list" className="h-4 w-4" /> Kit list
          </button>
        )}
        {inRobot.total > 0 && (
          <button className="btn h-9 px-3 text-sm" onClick={() => setPartsOpen(true)} title="Every part here, and how many are in the robot">
            <Icon name="cube" className="h-4 w-4" /> <span>Parts</span> <Progress {...inRobot} />
          </button>
        )}
        {canEdit && editing && place.sub && (
          <button className="btn h-9 px-3 text-sm" onClick={() => setNaming(title)}>
            Rename
          </button>
        )}
        {canEdit && (
          <button className={`h-9 px-3 text-sm ${editing ? "btn-primary" : "btn"}`} onClick={() => setEditing((e) => !e)}>
            <Icon name="pencil" className="h-4 w-4" /> {editing ? "Done editing" : "Edit steps"}
          </button>
        )}
        {!editing && live > 0 && (
          <button className="btn-primary h-10 px-4 active:scale-[0.98]" onClick={() => onBuild(true)}>
            <Icon name="play" className="h-4 w-4" /> Start building
          </button>
        )}
      </header>

      {canEdit && draftIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
          <span className="font-semibold text-amber-600">{draftIds.length === 1 ? "1 draft to check" : `${draftIds.length} drafts to check`}</span>
          <span className="hidden sm:inline min-w-0 flex-1 text-fg-2">Only the CAD Team sees them until they are approved.</span>
          <button className="btn h-9 px-3" disabled={approving} onClick={approveAll}>
            Approve all
          </button>
        </div>
      )}

      <div className="gap-4 max-lg:space-y-3 lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div className="lg:sticky lg:top-[calc(var(--topbar-h)+1rem)] lg:max-h-[calc(100vh-var(--topbar-h)-2rem)] lg:space-y-5 lg:self-start lg:overflow-y-auto">
          <ol className="flex gap-1.5 max-lg:overflow-x-auto max-lg:pb-1 lg:flex-col lg:gap-0.5" aria-label="Steps">
            <StepRow ref={sel === WHOLE || !step ? row : undefined} here={!step} onClick={() => show(WHOLE)} mark={<Icon name="cube" className="h-4 w-4" />} name="Whole view" />
            {list.map((s, i) => {
              const inner = standsFor(s);
              return (
                <StepRow
                  key={s.id}
                  ref={s === step ? row : undefined}
                  here={s === step}
                  done={isDone(s)}
                  critical={s.critical}
                  draft={s.draft}
                  onClick={() => show(s.id)}
                  mark={i + 1}
                  name={stepTitle(book, s, lang)}
                  team
                  icon={inner ? (inner.sub ? "layers" : "cube") : undefined}
                  end={inner && innerSteps(book, s) ? <Progress {...book.progress(inner)} /> : null}
                />
              );
            })}
          </ol>
          {editing && (
            <div className="flex flex-wrap gap-2 max-lg:mt-2">
              <button className="btn h-9 px-3 text-sm" onClick={() => setEditor({ kind: "step" })}>
                + Step
              </button>
              {branchKind && (
                <button className="btn h-9 px-3 text-sm" onClick={() => setEditor({ kind: branchKind })}>
                  {`+ ${branchLabel}`}
                </button>
              )}
            </div>
          )}
          <div className="rounded-lg border border-line bg-surface p-3 max-lg:hidden">{branches}</div>
        </div>

        <div ref={top} className="min-w-0 scroll-mt-32 space-y-3">
          {step ? (
            <StepCard
              key={editing ? "edit" : "read"}
              book={book}
              data={data}
              ready={ready}
              place={place}
              list={list}
              step={step}
              index={at}
              model={model}
              onReload={onReload}
              idle={building || !!editor}
              pictures={pictures}
              onPictures={setPictures}
              shotAt={shotAt}
              onShot={setShotAt}
              done={isDone(step)}
              canTick={canTick && !step.draft && !innerSteps(book, step)}
              canWork={canTick && !step.draft}
              robotId={canEdit ? robotId : null}
              approve={
                step.draft && canEdit ? (
                  <button className="btn-primary h-10 shrink-0 px-4 active:scale-[0.98]" disabled={approving} onClick={() => approve([step.id], (drafts.find((s) => list.indexOf(s) > at) ?? drafts.find((s) => s !== step))?.id)}>
                    Approve
                  </button>
                ) : null
              }
              onTick={(d) => tick(step, d)}
              onMissing={() => setMissingOf({ step })}
              onKit={() => setKitOf({ step })}
              onStep={show}
              onOpen={onOpen}
              tools={
                editing && (
                  <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-raised/60 px-3 py-2">
                    <button className="btn-primary h-9 px-3 text-sm" onClick={() => setEditor({ kind: step.kind, step })}>
                      <Icon name="pencil" className="h-4 w-4" /> Edit
                    </button>
                    <button className="btn h-9 px-3 text-sm" onClick={() => setEditor({ kind: "step", before: step.id })}>
                      + Step here
                    </button>
                    {branchKind && (
                      <button className="btn h-9 px-3 text-sm" onClick={() => setEditor({ kind: branchKind, before: step.id })}>
                        {`+ ${branchLabel} here`}
                      </button>
                    )}
                    <span className="flex-1" />
                    <button className="btn h-9 w-9 justify-center px-0" onClick={() => move(at, -1)} disabled={at === 0} aria-label="Move up">
                      ↑
                    </button>
                    <button className="btn h-9 w-9 justify-center px-0" onClick={() => move(at, 1)} disabled={at === list.length - 1} aria-label="Move down">
                      ↓
                    </button>
                    <button className="btn h-9 px-3 text-sm text-rose-600" onClick={() => remove(step)}>
                      Delete
                    </button>
                  </div>
                )
              }
            />
          ) : (
            <>
              {pictures && !whole3D ? (
                <button className="btn h-12 w-full justify-center" onClick={() => setWhole3D(true)}>
                  <Icon name="cube" className="h-4 w-4" /> Show in 3D
                </button>
              ) : (
                !building && !editor && overview
              )}
              <ReadySummary book={book} place={place} ready={ready} onGo={goTo} onMissing={() => setMissingOf({ place })} />
              {!list.length && <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">{canEdit ? "No steps yet. Edit steps to write the first one." : "No steps written here yet."}</p>}
              {/* What no step here stands for yet: a tap opens it (Harel, 2026-12-20: no system boxes page). */}
              {unplaced.length > 0 && (
                <section className="rounded-lg border border-dashed border-line p-2.5">
                  <p className="mb-1.5 text-xs text-subtle">{sys ? "Sub-assemblies not in a step here yet" : "Systems not in a step here yet"}</p>
                  <ul className="flex flex-wrap gap-1.5">
                    {unplaced.map((c) => (
                      <li key={c.id}>
                        <button onClick={() => onOpen(c.place)} className="press flex items-center gap-2 rounded-md border border-line px-2.5 py-1.5 text-sm text-fg-2 hover:bg-raised hover:text-fg pointer-coarse:min-h-10">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: c.color }} />
                          <span translate="no">{c.name}</span>
                          <Progress {...book.progress(c.place)} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
          {editing && (
            <p className="text-xs text-subtle">
              {!sys ? "A system step stands for a whole system; its own steps are written on its page. " : !place.sub ? "A sub-assembly is a step holding some of the system's parts; its own steps are written on its page. " : ""}
              {countUnused(book, place, new Set(list.flatMap((s) => stepKeys(book, s))))}
            </p>
          )}
        </div>
      </div>

      <Dialog open={naming !== null} onClose={() => setNaming(null)} title="Sub-assembly name">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void rename();
          }}
        >
          <input translate="no" className="input w-full" value={naming ?? ""} onChange={(e) => setNaming(e.target.value)} maxLength={80} placeholder="Gearbox" aria-label="Sub-assembly name" autoFocus />
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn min-h-10" onClick={() => setNaming(null)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary min-h-10" disabled={savingName || !naming?.trim()}>
              {savingName ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      </Dialog>

      {missingOf && <MissingWindow book={book} ready={ready} target={missingOf} onClose={() => setMissingOf(null)} />}
      {partsOpen && <PartsWindow book={book} data={data} place={place} title={title} canWork={canTick} onClose={() => setPartsOpen(false)} />}
      <Suspense>
        {editor && (
          <StepEditor
            robotId={robotId}
            book={book}
            data={data}
            place={place}
            list={list}
            model={model}
            onReload={onReload}
            target={editor}
            onClose={(id) => {
              setEditor(null);
              if (id) show(id);
            }}
          />
        )}
        {kitOf && <KitList robotId={robotId} book={book} ready={ready} target={kitOf} onClose={() => setKitOf(null)} />}
        {building && (
          <BuildMode
            robotId={robotId}
            title={title}
            book={book}
            data={data}
            ready={ready}
            place={place}
            list={live === list.length ? list : list.filter((s) => !s.draft)}
            model={model}
            onReload={onReload}
            pictures={pictures}
            onPictures={setPictures}
            isDone={isDone}
            canTick={canTick}
            onTick={tick}
            onMissing={(s) => setMissingOf({ step: s })}
            onOpen={onOpen}
            onClose={(id) => {
              onBuild(false);
              if (id) show(id);
            }}
          />
        )}
      </Suspense>
    </main>
  );
}

function StepRow({
  ref,
  here,
  done = false,
  critical = false,
  draft = false,
  onClick,
  mark,
  name,
  team = false,
  icon,
  end,
}: {
  ref?: React.Ref<HTMLLIElement>;
  here: boolean;
  done?: boolean;
  critical?: boolean;
  draft?: boolean; // Claude's, not approved yet
  onClick: () => void;
  mark: React.ReactNode;
  name: string;
  team?: boolean; // the team's own words, never translated
  icon?: "layers" | "cube";
  end?: React.ReactNode;
}) {
  return (
    <li ref={ref} className="shrink-0">
      <button
        type="button"
        onClick={onClick}
        aria-current={here ? "step" : undefined}
        className={`press flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm pointer-coarse:min-h-11 max-lg:border max-lg:border-line max-lg:bg-surface ${here ? "bg-accent/15 font-semibold text-fg ring-2 ring-accent ring-inset" : "text-fg-2 hover:bg-raised hover:text-fg"}`}
      >
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${done ? "bg-emerald-500 text-white" : draft ? "border-2 border-dashed border-amber-500 text-fg" : critical ? "bg-rose-500/15 text-rose-600" : "bg-raised text-fg"}`}>{done ? "✓" : mark}</span>
        {/* On a phone the strip is numbers; the step's name is right under it. */}
        <span translate={team ? "no" : undefined} dir={team ? "auto" : undefined} className={`min-w-0 flex-1 truncate ${team ? "max-lg:hidden" : "whitespace-nowrap"}`}>
          {icon && <Icon name={icon} className="mr-1 inline h-3.5 w-3.5 align-[-2px] text-muted" />}
          {name}
        </span>
        {draft && <span className="shrink-0 rounded bg-amber-500/15 px-1.5 text-[0.6875rem] font-semibold text-amber-600 max-lg:hidden">Draft</span>}
        <span className="max-lg:hidden">{end}</span>
      </button>
    </li>
  );
}

function StepCard({
  book,
  data,
  ready,
  place,
  list,
  step,
  index,
  model,
  onReload,
  idle,
  pictures,
  onPictures,
  shotAt,
  onShot,
  done,
  canTick,
  canWork,
  robotId,
  approve,
  onTick,
  onMissing,
  onKit,
  onStep,
  onOpen,
  tools: editTools,
}: {
  book: Book;
  data: AssemblyData;
  ready: Readiness;
  place: Place;
  list: AssemblyStep[];
  step: AssemblyStep;
  index: number;
  model: ViewerModel | null | undefined;
  onReload?: () => void;
  idle: boolean; // a window with its own 3D is open over this one
  pictures: boolean;
  onPictures: (on: boolean) => void;
  shotAt: number;
  onShot: (i: number) => void;
  done: boolean;
  canTick: boolean;
  canWork: boolean;
  robotId: string | null; // set for who writes steps: their browser keeps the stills a step has none of yet
  approve: React.ReactNode; // on a draft
  onTick: (done: boolean) => void;
  onMissing: () => void;
  onKit: () => void;
  onStep: (id: string) => void;
  onOpen: (p: Place) => void;
  tools: React.ReactNode;
}) {
  const lang = useLang();
  const view = useStepView(book, data, place, list, step, model);
  const at = Math.min(shotAt, view.shots.length - 1);
  const shot = view.shots[at];
  const [tools, setTools] = useState<SceneTools | null>(null);
  const flip = step.guide?.flip;
  const urls = useStills(tools, [
    ...view.scenes.map((scene, i) => ({ scene, url: view.shots.length > 1 ? view.shots[i].imageUrl : (view.shots[i].imageUrl ?? (robotId && step.guide ? null : "")) })),
    ...(view.flip ? [{ scene: view.flip.ok, url: flip?.okUrl }, { scene: view.flip.bad, url: flip?.badUrl }] : []),
  ]);
  const n = view.shots.length;
  useFillStills(robotId, step, urls);
  const inner = standsFor(step);
  const sentence = say(shot.text, lang);
  const live = !pictures && !!view.shown;
  return (
    <article id={`step-${step.id}`} className={`overflow-hidden rounded-lg border bg-surface ${step.critical ? "border-rose-500/70" : done ? "border-emerald-500/40" : "border-line"}`}>
      {editTools}
      <header className={`flex items-center gap-3 px-3 py-2.5 ${step.critical ? "bg-rose-500/10" : ""}`}>
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-bold tabular-nums ${done ? "bg-emerald-500 text-white" : "bg-raised text-fg"}`}>{index + 1}</span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg leading-tight font-semibold">
            {inner && <Icon name={inner.sub ? "layers" : "cube"} className="mr-1.5 inline h-4 w-4 align-[-2px] text-fg-2" />}
            <span translate="no" dir="auto">{stepTitle(book, step, lang)}</span>
          </h2>
          {step.draft && <p className="text-xs font-bold text-amber-600">Draft · only the CAD Team sees it</p>}
          {step.critical && <p className="text-xs font-bold text-rose-600">⚠ Critical step</p>}
          {!step.draft && <ReadyLine step={step} list={list} ready={ready} done={done} onMissing={onMissing} />}
          {editTools && lostParts(data, step) && <p className="text-xs font-semibold text-amber-600">CAD changed: some of its parts left the BOM. Edit it to check.</p>}
        </div>
        {step.draft ? approve : inner && !canTick ? <Progress {...book.progress(inner)} /> : <DoneButton step={step} done={done} canTick={canTick} onTick={onTick} />}
      </header>

      <div className="@container border-t border-line">
        <div className="@3xl:grid @3xl:grid-cols-[minmax(0,1fr)_19rem]">
          <div className="min-w-0 @3xl:border-r @3xl:border-line">
            <div className="relative aspect-[4/3] bg-surface sm:aspect-[16/10]">
              {!idle && <StepPicture data={data} view={view} shot={at} url={urls[at] || null} pictures={pictures} model={model} onLive={() => onPictures(false)} onReload={onReload} onTools={setTools} />}
              {view.shown && (
                <button type="button" onClick={() => onPictures(!pictures)} className="press absolute top-2 right-2 z-10 rounded-md border border-line bg-surface/95 px-2 py-1 text-xs font-semibold text-fg-2 shadow-sm pointer-coarse:min-h-9">
                  {pictures ? "Show in 3D" : "Pictures only"}
                </button>
              )}
            </div>
            <div className="space-y-3 border-t border-line p-3">
              {sentence && (
                <p translate="no" dir="auto" className="text-lg leading-snug font-medium">
                  {sentence}
                </p>
              )}
              {live && !idle && <Player key={view.scenes[at].id} tools={tools} scene={view.scenes[at]} />}
              {n > 1 && (
                <ul className="flex gap-2 overflow-x-auto pb-1">
                  {view.shots.map((s, i) => (
                    <li key={s.id} className="shrink-0">
                      <button type="button" onClick={() => onShot(i)} aria-label={`Picture ${i + 1}`} aria-current={i === at || undefined} className={`press relative block aspect-[16/10] w-28 overflow-hidden rounded-md border-2 bg-[#f4f5f8] ${i === at ? "border-accent" : "border-line"}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {urls[i] && <img src={urls[i]} alt="" className="h-full w-full object-cover" />}
                        <span className={`absolute top-1 left-1 rounded px-1.5 text-xs font-bold tabular-nums ${i === at ? "bg-accent text-white" : "bg-white/90 text-black"}`}>{i + 1}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {inner?.systemId && (
                <button className="btn-primary h-10 px-4" onClick={() => onOpen(inner)}>
                  Open {inner.sub ? book.subName(inner.systemId, inner.sub) : book.systemName(inner.systemId)} →
                </button>
              )}
            </div>
          </div>
          <div className="p-3 max-@3xl:border-t max-@3xl:border-line">
            <StepSide book={book} data={data} ready={ready} step={step} view={view} done={done} canWork={canWork} flipUrls={[urls[n] ?? null, urls[n + 1] ?? null]} onKit={onKit} onStep={onStep} />
          </div>
        </div>
      </div>

      <footer className="flex items-center justify-between gap-2 border-t border-line p-3">
        <button className="btn h-10 px-4" onClick={() => onStep(index ? list[index - 1].id : WHOLE)}>
          Back
        </button>
        {index < list.length - 1 && (
          <button className={`h-10 px-5 ${done ? "btn-primary" : "btn"}`} onClick={() => onStep(list[index + 1].id)}>
            Next step
          </button>
        )}
      </footer>
    </article>
  );
}

// One tap: done, with who and when; another tap takes it back.
function DoneButton({ step, done, canTick, onTick }: { step: AssemblyStep; done: boolean; canTick: boolean; onTick: (done: boolean) => void }) {
  if (!canTick && !done) return null;
  return (
    <span className="flex shrink-0 flex-col items-end gap-0.5">
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        disabled={!canTick}
        onClick={() => onTick(!done)}
        className={`press inline-flex h-10 items-center gap-1.5 rounded-md px-4 font-semibold active:scale-[0.98] ${done ? "bg-emerald-500/15 text-emerald-600" : "bg-emerald-600 text-white hover:bg-emerald-700"}`}
      >
        ✓ <span>Done</span>
      </button>
      {done && step.tick && (
        <span className="text-[0.6875rem] text-subtle">
          <span translate="no">{step.tick.by ?? "Someone"}</span> · <LocalTime at={step.tick.at} />
        </span>
      )}
    </span>
  );
}

// How many steps the sub-assembly or system a step stands for has (0 for a plain step).
export function innerSteps(book: Book, s: AssemblyStep) {
  const inner = standsFor(s);
  return inner ? book.steps(inner).length : 0;
}

function countUnused(book: Book, place: Place, used: Set<string>) {
  if (!place.systemId) return "";
  // By part: one with some copies in a step counts as in one.
  const usedKeys = new Set([...used].map(itemKey));
  const all = book.keys(place).filter((k) => place.sub || !book.subOfKey.has(k));
  const left = all.filter((k) => !usedKeys.has(k)).length;
  return left ? `${left} part${left === 1 ? "" : "s"} here aren't in a step yet (not every part needs one).` : "";
}
