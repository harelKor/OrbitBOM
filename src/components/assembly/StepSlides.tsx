"use client";

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { deleteAssemblyStep, renameAssemblySub, reorderAssemblySteps, tickAssemblyStep } from "@/app/(app)/robots/[robotId]/assembly/actions";
import type { ViewerModel } from "@/components/dashboard/ModelCanvas";
import { Checkbox } from "@/components/ui/Checkbox";
import { Icon } from "@/components/ui/Icon";
import { LocalTime } from "@/components/ui/LocalTime";
import { toast } from "@/components/ui/Toaster";
import { byPart, holds, itemKey, perCopy, splitModel } from "@/lib/assembly/copies";
import { placeKey, subColor, systemColor, type Place } from "@/lib/assembly/groups";
import { whereText, type Need, type Readiness, type Target } from "@/lib/assembly/ready";
import { childOf, earlierKeys, earlierPieces, piecesModel, standsFor, stepKeys, stepPiece, stepRefsOf, stepTitle, wholeKeys, type Book } from "@/lib/assembly/view";
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
import { NEW_PART, OLD_PART } from "./colors";
import { MissingWindow } from "./MissingWindow";
import { Thumb } from "./PartSearch";
import { PartsWindow, partsOf, robotProgress } from "./PartsWindow";
import { Progress } from "./Progress";
import { StepRobotButton } from "./RobotCount";
import { ReadyLine, ReadySummary } from "./ReadyLine";
import { StepCanvas } from "./StepCanvas";
import { StepEditor, type EditorTarget } from "./StepEditor";
import { askConfirm } from "@/components/ui/useConfirm";
import { Dialog } from "@/components/Dialog";
import { safeAction } from "@/lib/safeAction";

// It brings the shop map with it.
const KitList = lazy(() => import("./KitList").then((m) => ({ default: m.KitList })));

// The robot's, a system's or a sub-assembly's steps as slides down the page (Harel, 2026-11-10). Each has a done
// box; steps already done when the page opened sit in a folded Finished section on top, ones ticked
// now stay where they are. When the first step still to do is off screen, an arrow brings it back.
// Only the slide nearest the middle of the screen draws live 3D; the others show their still.
export function StepSlides({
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
  jump: { key: string; n: number } | null; // a part tapped in the top 3D: go to its next step
}) {
  const list = book.steps(place);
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
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const isDone = (s: AssemblyStep) => {
    const inner = standsFor(s);
    if (inner && book.steps(inner).length) return book.done(s);
    return ticks[s.id] ?? !!s.tick;
  };
  // Done when the page opened: kept for the visit (the parent remounts this per place).
  const [finished] = useState(() => new Set(list.filter((s) => book.done(s)).map((s) => s.id)));
  const [showFinished, setShowFinished] = useState(false);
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
    const inner = standsFor(s);
    // A sub-assembly step is the sub-assembly: it goes with its steps (Harel, 2026-12-20).
    const n = s.kind === "sub" && inner ? book.steps(inner).length : 0;
    // Kept in Settings → Recently deleted for 30 days, stills and all (2026-12-21).
    const body =
      s.kind === "sub"
        ? `This deletes the sub-assembly${n ? (n === 1 ? " and its step" : ` and its ${n} steps`) : ""}; its parts go back to the system. It stays in Settings → Recently deleted for 30 days.`
        : "It stays in Settings → Recently deleted for 30 days.";
    if (!(await askConfirm({ title: `Delete ${s.kind === "sub" ? "sub-assembly" : "step"} "${stepTitle(book, s) || "Step"}"?`, body, confirm: "Delete", danger: true }))) return;
    const r = await safeAction(() => deleteAssemblyStep(robotId, s.id));
    // The action's reply already carries the page drawn again (it revalidates).
    if (r.error) toast(r.error, true);
  };
  // The sub-assembly's name, asked in an Orbit window (not the browser's prompt(): Q7, 2026-12-21).
  const [naming, setNaming] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const rename = async () => {
    const sub = place.sub;
    const systemId = place.systemId;
    const name = naming?.trim();
    if (!sub || !systemId || !name) return;
    setSavingName(true);
    const r = await safeAction(() => renameAssemblySub(robotId, systemId, sub, name));
    setSavingName(false);
    // The action's reply already carries the page drawn again (it revalidates).
    if (r.error) toast(r.error, true);
    else setNaming(null);
  };

  // The slide nearest the middle of the screen gets the live 3D.
  const [active, setActive] = useState<string | null>(null);
  const slides = useRef(new Map<string, HTMLElement>());
  useEffect(() => {
    let frame = 0;
    const pick = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const mid = window.innerHeight / 2;
        let best: { id: string; d: number } | null = null;
        for (const [id, el] of slides.current) {
          const r = el.getBoundingClientRect();
          if (r.bottom < 0 || r.top > window.innerHeight) continue;
          const d = Math.abs((r.top + r.bottom) / 2 - mid);
          if (!best || d < best.d) best = { id, d };
        }
        setActive((a) => best?.id ?? a);
      });
    };
    pick();
    window.addEventListener("scroll", pick, { passive: true });
    window.addEventListener("resize", pick);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", pick);
      window.removeEventListener("resize", pick);
    };
  }, [list.length, showFinished]);

  // The first step still to do (after the last finished one), and whether it's off screen.
  const next = list.find((s) => !finished.has(s.id) && !isDone(s)) ?? null;
  const [away, setAway] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (!next) return;
    const check = () => {
      const el = slides.current.get(next.id);
      if (!el) return setAway(null);
      const r = el.getBoundingClientRect();
      // Down only once the reader has scrolled away (not for the next step just under the 3D).
      setAway(r.bottom < 80 ? "up" : r.top > window.innerHeight - 80 && window.scrollY > 200 ? "down" : null);
    };
    const first = requestAnimationFrame(check);
    window.addEventListener("scroll", check, { passive: true });
    return () => {
      cancelAnimationFrame(first);
      window.removeEventListener("scroll", check);
    };
  }, [next]);

  // A link to one step (#step-<id>): scrolled to once it's drawn.
  useEffect(() => {
    const id = location.hash.match(/^#step-([0-9a-f-]{36})$/)?.[1];
    if (!id) return;
    const t = setTimeout(() => {
      if (finished.has(id)) setShowFinished(true);
      setTimeout(() => slides.current.get(id)?.scrollIntoView({ block: "center", behavior: "smooth" }), 50);
    }, 0);
    return () => clearTimeout(t);
  }, [finished]);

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
    const t = setTimeout(() => {
      if (finished.has(target.id)) setShowFinished(true);
      setActive(target.id);
      setTimeout(() => slides.current.get(target.id)?.scrollIntoView({ block: "center", behavior: "smooth" }), 50);
    }, 0);
    return () => clearTimeout(t);
  });

  // A step named in the summary: here, or in a place under this one.
  const goTo = (p: Place, id: string) => {
    if (placeKey(p) !== placeKey(place)) return onOpen(p, id);
    if (finished.has(id)) setShowFinished(true);
    setActive(id);
    setTimeout(() => slides.current.get(id)?.scrollIntoView({ block: "center", behavior: "smooth" }), 50);
  };
  const [missingOf, setMissingOf] = useState<Target | null>(null);
  const [kitOf, setKitOf] = useState<Target | null>(null);
  const [partsOpen, setPartsOpen] = useState(false);
  const inRobot = useMemo(() => robotProgress(partsOf(book, data, place)), [book, data, place]);

  const used = new Set(list.flatMap((s) => stepKeys(book, s)));
  const done = list.filter(isDone).length;
  const slide = (s: AssemblyStep) => {
    const i = list.indexOf(s);
    return (
      <Slide
        key={s.id}
        ref={(el) => {
          if (el) slides.current.set(s.id, el);
          else slides.current.delete(s.id);
        }}
        n={i + 1}
        step={s}
        book={book}
        data={data}
        ready={ready}
        onMissing={() => setMissingOf({ step: s })}
        onKit={() => setKitOf({ step: s })}
        list={list}
        index={i}
        model={model}
        onReload={onReload}
        live={active === s.id}
        onLive={() => setActive(s.id)}
        done={isDone(s)}
        canTick={canTick && !innerSteps(book, s)}
        canWork={canTick}
        onTick={(d) => tick(s, d)}
        onOpenInner={() => {
          const inner = standsFor(s);
          if (inner) onOpen(inner);
        }}
        edit={
          editing
            ? {
                onEdit: () => setEditor({ kind: s.kind, step: s }),
                onUp: i > 0 ? () => move(i, -1) : undefined,
                onDown: i < list.length - 1 ? () => move(i, 1) : undefined,
                onDelete: () => remove(s),
                onInsert: () => setEditor({ kind: "step", before: s.id }),
                onInsertBranch: branchKind ? () => setEditor({ kind: branchKind, before: s.id }) : undefined,
                branchLabel,
              }
            : null
        }
      />
    );
  };
  const early = list.filter((s) => finished.has(s.id));
  const rest = list.filter((s) => !finished.has(s.id));

  return (
    <main className="min-w-0 space-y-4">
      <header className="flex flex-wrap items-center gap-3">
        {place.sub && <span className="h-4 w-4 rounded" style={{ background: subColor(place.sub) }} />}
        <h1 translate="no" className="display min-w-0 truncate text-2xl text-accent">{title}</h1>
        {place.sub && sys && <span className="text-sm text-muted">in {sys.name}</span>}
        {!sys && <span className="text-sm text-muted">whole robot</span>}
        <Progress done={done} total={list.length} />
        <span className="flex-1" />
        {sys && ready.known && done < list.length + (list.length ? 0 : 1) && (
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
      </header>

      <ReadySummary book={book} place={place} ready={ready} onGo={goTo} onMissing={() => setMissingOf({ place })} />

      {early.length > 0 && (
        <section className="rounded-lg border border-line bg-surface">
          <button className="press flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold pointer-coarse:min-h-11" onClick={() => setShowFinished((v) => !v)} aria-expanded={showFinished}>
            <span className="text-fg-2">{showFinished ? "▾" : "▸"}</span>
            Finished
            <span className="rounded-full bg-emerald-500/15 px-1.5 text-[0.6875rem] text-emerald-600 tabular-nums">{early.length}</span>
          </button>
          {showFinished && <div className="space-y-4 border-t border-line p-3">{early.map(slide)}</div>}
        </section>
      )}

      {rest.map(slide)}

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
                  {c.name}
                  <Progress {...book.progress(c.place)} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {editing && (
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary h-10 px-4" onClick={() => setEditor({ kind: "step" })}>
            + Step
          </button>
          {branchKind && (
            <button className="btn h-10 px-4" onClick={() => setEditor({ kind: branchKind })}>
              <Icon name={branchKind === "sub" ? "layers" : "cube"} className="h-4 w-4" /> {`+ ${branchLabel}`}
            </button>
          )}
        </div>
      )}

      {editing && (
        <p className="text-xs text-subtle">
          {!sys ? "A system step stands for a whole system; its own steps are written on its page. " : !place.sub ? "A sub-assembly is a step holding some of the system's parts; its own steps are written on its page. " : ""}
          {countUnused(book, place, used)}
        </p>
      )}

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

      {editor && <StepEditor robotId={robotId} book={book} data={data} place={place} list={list} model={model} onReload={onReload} target={editor} onClose={() => setEditor(null)} />}

      {missingOf && <MissingWindow book={book} ready={ready} target={missingOf} onClose={() => setMissingOf(null)} />}
      {partsOpen && <PartsWindow book={book} data={data} place={place} title={title} canWork={canTick} onClose={() => setPartsOpen(false)} />}
      {kitOf && (
        <Suspense>
          <KitList robotId={robotId} book={book} ready={ready} target={kitOf} onClose={() => setKitOf(null)} />
        </Suspense>
      )}

      {away && next && (
        <button
          onClick={() => slides.current.get(next.id)?.scrollIntoView({ block: "center", behavior: "smooth" })}
          className="btn-primary fixed right-4 bottom-4 z-30 h-11 animate-pop px-4 shadow-lg active:scale-[0.98]"
        >
          {away === "up" ? "↑" : "↓"} Back to step {list.indexOf(next) + 1}
        </button>
      )}
    </main>
  );
}

// How many steps the sub-assembly or system a step stands for has (0 for a plain step).
function innerSteps(book: Book, s: AssemblyStep) {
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

type SlideEdit = { onEdit: () => void; onUp?: () => void; onDown?: () => void; onDelete: () => void; onInsert: () => void; onInsertBranch?: () => void; branchLabel: string };

function Slide({
  ref,
  n,
  step,
  book,
  data,
  ready,
  onMissing,
  onKit,
  list,
  index,
  model,
  onReload,
  live,
  onLive,
  done,
  canTick,
  canWork,
  onTick,
  onOpenInner,
  edit,
}: {
  ref: (el: HTMLElement | null) => void;
  n: number;
  step: AssemblyStep;
  book: Book;
  data: AssemblyData;
  ready: Readiness;
  onMissing: () => void;
  onKit: () => void;
  list: AssemblyStep[];
  index: number;
  model: ViewerModel | null | undefined;
  onReload?: () => void; // set when the model couldn't be fetched
  live: boolean;
  onLive: () => void;
  done: boolean;
  canTick: boolean;
  canWork: boolean;
  onTick: (done: boolean) => void;
  onOpenInner: () => void;
  edit: SlideEdit | null;
}) {
  const own = useMemo(() => stepKeys(book, step), [book, step]);
  const inner = standsFor(step);
  // A system step is drawn in its system's colour, a sub-assembly step in its sub-assembly's.
  const innerColor = inner?.systemId ? (inner.sub ? subColor(inner.sub) : systemColor(book.systems.findIndex((s) => s.id === inner.systemId))) : null;
  // Earlier steps brought in whole: each in its own single colour (Harel, 2026-11-10).
  const refs = useMemo(() => stepRefsOf(book, list, step), [book, list, step]);
  const refKeys = useMemo(() => refs.flatMap((r) => r.keys), [refs]);
  const before = useMemo(() => earlierKeys(book, list, index).filter((k) => !own.includes(k) && !refKeys.includes(k)), [book, list, index, own, refKeys]);
  // Each part from its own system's copies (shared COTS keys are in every system).
  // Every copy on its own, so a step holding one screw of many draws just that one in its colour.
  const shown = useMemo(
    () => (model ? splitModel(piecesModel(model, [...earlierPieces(book, list, index), ...refs.flatMap((r) => r.pieces), stepPiece(book, step)])) : null),
    [model, book, list, index, refs, step],
  );
  const colors = useMemo(() => {
    const m = new Map<string, string>();
    for (const k of before) m.set(k, OLD_PART);
    for (const r of refs) for (const k of r.keys) m.set(k, r.color);
    for (const k of own) m.set(k, innerColor ?? NEW_PART);
    return shown ? perCopy(shown, m) : m;
  }, [before, refs, own, innerColor, shown]);
  const partByKey = useMemo(() => new Map(data.parts.map((p) => [p.key, p])), [data.parts]);
  const names = useMemo(() => {
    const m = new Map(data.parts.map((p) => [p.key, p.name]));
    return shown ? perCopy(shown, m) : m;
  }, [data.parts, shown]);
  const ownParts = byPart(own).flatMap(({ key, copies }) => (partByKey.get(key) ? [{ ...partByKey.get(key)!, qty: copies ?? partByKey.get(key)!.qty }] : []));
  // A part tapped in the step's 3D opens its window (Harel, 2026-11-11).
  const openPart = useCallback(
    (key: string | null) => {
      const p = key ? partByKey.get(itemKey(key)) : undefined;
      if (p) void openPartWindow(p.id);
    },
    [partByKey],
  );
  const missing = step.kind === "step" && step.partKeys.some((k) => !partByKey.has(itemKey(k)));
  const label = stepTitle(book, step);
  // Per part, how many of the copies this step takes are here (the robot's column can take one part
  // from several systems). None once it's done.
  const waits = useMemo(() => {
    const m = new Map<string, { here: number; copies: number; where: string }>();
    if (done) return m;
    for (const x of ready.step(step).needs) {
      const e = m.get(x.part.key) ?? { here: 0, copies: 0, where: "" };
      m.set(x.part.key, { here: e.here + x.here, copies: e.copies + x.copies, where: e.where || (x.short ? whereText(x.where) : "") });
    }
    return m;
  }, [ready, step, done]);

  // What this step takes of each part, for its In Robot button.
  const needsOf = useMemo(() => {
    const m = new Map<string, Need[]>();
    if (ready.known) for (const x of ready.step(step).needs) m.set(x.part.key, [...(m.get(x.part.key) ?? []), x]);
    return m;
  }, [ready, step]);

  return (
    <>
      {edit && (
        <div className="flex gap-2">
          <button onClick={edit.onInsert} className="press flex-1 rounded-md border border-dashed border-line py-1 text-xs font-semibold text-muted hover:bg-raised hover:text-fg pointer-coarse:min-h-9">
            + Step here
          </button>
          {edit.onInsertBranch && (
            <button onClick={edit.onInsertBranch} className="press flex-1 rounded-md border border-dashed border-line py-1 text-xs font-semibold text-muted hover:bg-raised hover:text-fg pointer-coarse:min-h-9">
              {`+ ${edit.branchLabel} here`}
            </button>
          )}
        </div>
      )}
      <article
        ref={ref}
        id={`step-${step.id}`}
        className={`scroll-mt-28 overflow-hidden rounded-lg border bg-surface ${step.critical ? "border-rose-500/70" : done ? "border-emerald-500/40" : "border-line"}`}
      >
        <header className={`flex items-center gap-3 border-b px-3 py-2 ${step.critical ? "border-rose-500/40 bg-rose-500/10" : "border-line"}`}>
          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold tabular-nums ${done ? "bg-emerald-500 text-white" : "bg-raised text-fg"}`}>{n}</span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-semibold">
              {inner && <Icon name={inner.sub ? "layers" : "cube"} className="mr-1.5 inline h-4 w-4 align-[-2px] text-fg-2" />}
              {label}
            </h2>
            {step.critical && <p className="text-xs font-bold text-rose-600">⚠ Critical step</p>}
            <ReadyLine step={step} list={list} ready={ready} done={done} onMissing={onMissing} />
            {missing && edit && <p className="text-xs font-semibold text-amber-600">CAD changed: some of its parts left the BOM. Edit it to check.</p>}
          </div>
          {edit ? (
            <div className="flex shrink-0 items-center gap-1">
              <button className="btn h-9 w-9 justify-center px-0" onClick={edit.onUp} disabled={!edit.onUp} aria-label="Move up">
                ↑
              </button>
              <button className="btn h-9 w-9 justify-center px-0" onClick={edit.onDown} disabled={!edit.onDown} aria-label="Move down">
                ↓
              </button>
              <button className="btn h-9 px-3 text-sm" onClick={edit.onEdit}>
                Edit
              </button>
              <button className="btn h-9 px-3 text-sm text-rose-600" onClick={edit.onDelete}>
                Delete
              </button>
            </div>
          ) : inner && !canTick ? (
            <Progress {...book.progress(inner)} />
          ) : (
            <span className="flex shrink-0 flex-col items-end">
              <Checkbox checked={done} onChange={onTick} label="Done">
                <span className="font-semibold">Done</span>
              </Checkbox>
              {done && step.tick && (
                <span className="text-[0.6875rem] text-subtle">
                  {step.tick.by ?? "Someone"} · <LocalTime at={step.tick.at} />
                </span>
              )}
            </span>
          )}
        </header>
        {/* The 3D gets most of the width, the text a narrow column beside it (Harel, 2026-11-11).
            By the slide's own width: next to the branches it is narrow, so the text goes under. */}
        <div className="@container">
        <div className="grid @2xl:grid-cols-[minmax(0,1fr)_15rem] @4xl:grid-cols-[minmax(0,1fr)_17rem]">
          <div className="relative aspect-[16/10] border-line bg-surface max-@2xl:border-b @2xl:border-r">
            {live && shown ? (
              <StepCanvas model={shown} colors={colors} camera={step.camera} names={names} cube={false} onPick={openPart} />
            ) : (
              <button onClick={onReload ?? onLive} className="absolute inset-0 flex items-center justify-center" aria-label={onReload ? "Load the 3D again" : "Show this step in 3D"}>
                {step.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={step.imageUrl} alt="" className="h-full w-full object-contain" loading="lazy" />
                ) : (
                  <span className="text-sm text-muted">{onReload ? "The 3D didn't load. Tap to try again" : model ? "Tap to show in 3D" : model === null ? "No 3D model yet" : "Loading the 3D view…"}</span>
                )}
                {step.imageUrl && model && <span className="absolute right-2 bottom-2 rounded bg-surface/90 px-2 py-0.5 text-[0.6875rem] font-semibold text-fg-2 shadow-sm">Tap for 3D</span>}
              </button>
            )}
          </div>
          <div className="space-y-3 p-3">
            {step.body && <p translate="no" dir="auto" className="text-base leading-relaxed whitespace-pre-wrap text-fg">{step.body}</p>}
            {inner?.systemId && (
              <button className="btn-primary h-10 px-4" onClick={onOpenInner}>
                Open {inner.sub ? book.subName(inner.systemId, inner.sub) : book.systemName(inner.systemId)} →
              </button>
            )}
            {refs.length > 0 && (
              <div>
                <p className="label mb-1">Brings in</p>
                <ul className="space-y-1 text-[0.9375rem]">
                  {refs.map((r) => (
                    <li key={r.step.id}>
                      <a href={`#step-${r.step.id}`} className="press flex items-center gap-2 rounded px-1 py-0.5 hover:bg-raised pointer-coarse:min-h-9">
                        <span className="h-3.5 w-3.5 shrink-0 rounded-sm" style={{ background: r.color }} />
                        <span className="shrink-0 font-semibold tabular-nums">Step {r.n}</span>
                        <span className="min-w-0 flex-1 truncate text-fg-2">{stepTitle(book, r.step)}</span>
                        <span className="shrink-0 text-xs text-subtle tabular-nums">{r.keys.length} part{r.keys.length === 1 ? "" : "s"}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {!inner && ownParts.length > 0 && (
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <p className="label">Parts in this step</p>
                  {ready.known && !done && (
                    <button className="press rounded px-1.5 text-xs font-semibold text-accent hover:bg-raised pointer-coarse:min-h-9" onClick={onKit}>
                      Kit list
                    </button>
                  )}
                </div>
                <ul className="space-y-1 text-[0.9375rem]">
                  {ownParts.map((p) => (
                    <li key={p.key} className="flex items-center gap-1.5">
                      {/* A tap opens the part's window, as in the 3D (Harel, 2026-12-25). */}
                      <button type="button" onClick={() => void openPartWindow(p.id)} className="press -mx-1 flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-0.5 text-left hover:bg-raised pointer-coarse:min-h-10">
                        <Thumb url={p.thumbUrl} small />
                        <span className="min-w-0 flex-1">
                          <span translate="no" className="block truncate">{p.name}</span>
                          {/* The number goes under the name: the row also holds the In Robot button. */}
                          {(p.number || p.cots) && <span className={`block truncate text-[0.6875rem] ${p.number ? "font-mono text-subtle" : "font-semibold text-amber-600"}`}>{p.number ?? "COTS"}</span>}
                          {waits.get(p.key)?.where && <span className="block truncate text-xs text-amber-600">{waits.get(p.key)!.where}</span>}
                        </span>
                        {waits.get(p.key)?.where ? (
                          <span className="shrink-0 text-xs font-semibold text-amber-600 tabular-nums">{`${waits.get(p.key)!.here} of ${waits.get(p.key)!.copies}`}</span>
                        ) : (
                          <span className="shrink-0 text-xs text-fg-2 tabular-nums">×{p.qty}</span>
                        )}
                      </button>
                      <StepRobotButton needs={needsOf.get(p.key) ?? []} canWork={canWork} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
        </div>
      </article>
    </>
  );
}
