"use client";

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { approveAssemblySteps, deleteAssemblyStep, renameAssemblySub, reorderAssemblySteps, tickAssemblyStep } from "@/app/(app)/robots/[robotId]/assembly/actions";
import type { ViewerModel } from "@/components/dashboard/ModelCanvas";
import { Dialog } from "@/components/Dialog";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { holds, itemKey } from "@/lib/assembly/copies";
import { placeKey, subColor, systemColor, type Place } from "@/lib/assembly/groups";
import type { Readiness, Target } from "@/lib/assembly/ready";
import { childOf, standsFor, stepKeys, stepTitle, wholeKeys, type Book } from "@/lib/assembly/view";
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
import { safeAction } from "@/lib/safeAction";
import { Branches } from "./Branches";
import { MissingWindow } from "./MissingWindow";
import { PartsWindow, partsOf, robotProgress } from "./PartsWindow";
import { Progress } from "./Progress";
import { NextSteps, ReadySummary } from "./ReadyLine";
import { usePictures } from "./ShotStage";
import { StepCard } from "./StepCard";
import type { EditorTarget } from "./StepEditor";

const cardOf = (id: string) => document.getElementById(`step-${id}`);

// These bring the shop map, or are only for some.
const KitList = lazy(() => import("./KitList").then((m) => ({ default: m.KitList })));
const StepEditor = lazy(() => import("./StepEditor").then((m) => ({ default: m.StepEditor })));

// The robot's, a system's or a sub-assembly's steps as cards down the page, read by scrolling like LEGO
// instructions (Harel, 2026-11-10 and again 2026-12-26: "not via buttons"). First the whole view, then a
// card a step, its pictures under each other. Only the picture nearest the middle of the screen is live
// 3D; the others show their still. Steps done when the page opened sit folded under Finished, ones
// ticked now stay where they are, and an arrow brings back the first one still to do.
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
  overview,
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
  overview: React.ReactNode; // the place's 3D as a whole
}) {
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

  // Done when the page opened: kept for the visit (the parent remounts this per place).
  const [finished] = useState(() => new Set(list.filter((s) => !s.draft && book.done(s)).map((s) => s.id)));
  const [showFinished, setShowFinished] = useState(false);
  const [active, setActive] = useState<string | null>(null); // the live picture, "<step>:<n>"
  // To a step's card. The address keeps it (#step-<id>), so a reload or a sent link opens it.
  const show = useCallback(
    (id: string) => {
      if (finished.has(id)) setShowFinished(true);
      const { pathname, search } = window.location;
      window.history.replaceState(null, "", `${pathname}${search}#step-${id}`);
      setTimeout(() => cardOf(id)?.scrollIntoView({ block: "start", behavior: "smooth" }), 50);
    },
    [finished],
  );
  // The picture nearest the middle goes live once the scrolling rests: starting a 3D view for each one
  // that passes would make a phone stutter.
  const cards = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let rest: ReturnType<typeof setTimeout> | undefined;
    const pick = () => {
      const h = window.innerHeight;
      let best: { id: string; d: number } | null = null;
      for (const el of cards.current?.querySelectorAll<HTMLElement>("[data-shot]") ?? []) {
        const r = el.getBoundingClientRect();
        if (r.bottom < h * 0.3 || r.top > h * 0.7) continue;
        const d = Math.abs((r.top + r.bottom) / 2 - h / 2);
        if (!best || d < best.d) best = { id: el.dataset.shot!, d };
      }
      setActive(best?.id ?? null);
    };
    const later = () => {
      clearTimeout(rest);
      rest = setTimeout(pick, 160);
    };
    later();
    window.addEventListener("scroll", later, { passive: true });
    window.addEventListener("resize", later);
    return () => {
      clearTimeout(rest);
      window.removeEventListener("scroll", later);
      window.removeEventListener("resize", later);
    };
  }, [list.length, showFinished]);
  // The first step still to do, and whether it's off screen.
  const next = list.find((s) => !s.draft && !finished.has(s.id) && !isDone(s))?.id ?? null;
  const [away, setAway] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (!next) return;
    const check = () => {
      const r = cardOf(next)?.getBoundingClientRect();
      // Down only once the reader has scrolled away (not for the next step just under the 3D).
      setAway(!r ? null : r.bottom < 80 ? "up" : r.top > window.innerHeight - 80 && window.scrollY > 200 ? "down" : null);
    };
    const first = requestAnimationFrame(check);
    window.addEventListener("scroll", check, { passive: true });
    return () => {
      cancelAnimationFrame(first);
      window.removeEventListener("scroll", check);
    };
  }, [next]);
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
    const t = setTimeout(() => show(id), 0);
    return () => clearTimeout(t);
  }, [show]);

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

  const early = list.filter((s) => finished.has(s.id));
  const after = place.sub ? book.steps({ systemId: place.systemId, sub: null }).find((s) => s.kind === "sub" && s.subRef === place.sub) : undefined;
  const card = (s: AssemblyStep) => {
    const i = list.indexOf(s);
    return (
      <StepCard
        key={s.id}
        book={book}
        data={data}
        ready={ready}
        place={place}
        list={list}
        step={s}
        index={i}
        model={model}
        onReload={onReload}
        live={!editor && !pictures && active?.startsWith(`${s.id}:`) ? Number(active.split(":")[1]) : null}
        onLive={(n) => {
          setPictures(false);
          setActive(`${s.id}:${n}`);
        }}
        done={isDone(s)}
        canTick={canTick && !s.draft && !innerSteps(book, s)}
        canWork={canTick && !s.draft}
        robotId={canEdit ? robotId : null}
        approve={
          s.draft && canEdit ? (
            <button className="btn-primary h-10 shrink-0 px-4 active:scale-[0.98]" disabled={approving} onClick={() => approve([s.id], (drafts.find((x) => list.indexOf(x) > i) ?? drafts.find((x) => x !== s))?.id)}>
              Approve
            </button>
          ) : null
        }
        onTick={(d) => tick(s, d)}
        onMissing={() => setMissingOf({ step: s })}
        onKit={() => setKitOf({ step: s })}
        onStep={show}
        onOpen={onOpen}
        tools={
          editing && (
            <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-raised/60 px-3 py-2">
              <button className="btn-primary h-9 px-3 text-sm" onClick={() => setEditor({ kind: s.kind, step: s })}>
                <Icon name="pencil" className="h-4 w-4" /> Edit
              </button>
              <button className="btn h-9 px-3 text-sm" onClick={() => setEditor({ kind: "step", before: s.id })}>
                + Step here
              </button>
              {branchKind && (
                <button className="btn h-9 px-3 text-sm" onClick={() => setEditor({ kind: branchKind, before: s.id })}>
                  {`+ ${branchLabel} here`}
                </button>
              )}
              <span className="flex-1" />
              <button className="btn h-9 w-9 justify-center px-0" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">
                ↑
              </button>
              <button className="btn h-9 w-9 justify-center px-0" onClick={() => move(i, 1)} disabled={i === list.length - 1} aria-label="Move down">
                ↓
              </button>
              <button className="btn h-9 px-3 text-sm text-rose-600" onClick={() => remove(s)}>
                Delete
              </button>
            </div>
          )
        }
      />
    );
  };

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
        {model && list.length > 0 && (
          <button className="btn h-9 px-3 text-sm" onClick={() => setPictures(!pictures)}>
            {pictures ? "Show in 3D" : "Pictures only"}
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

      {canEdit && draftIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
          <span className="font-semibold text-amber-600">{draftIds.length === 1 ? "1 draft to check" : `${draftIds.length} drafts to check`}</span>
          <span className="hidden sm:inline min-w-0 flex-1 text-fg-2">Only the CAD Team sees them until they are approved.</span>
          <button className="btn h-9 px-3" disabled={approving} onClick={approveAll}>
            Approve all
          </button>
        </div>
      )}

      <div className="gap-4 max-lg:space-y-3 lg:grid lg:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="lg:sticky lg:top-[calc(var(--topbar-h)+1rem)] lg:max-h-[calc(100vh-var(--topbar-h)-2rem)] lg:space-y-3 lg:self-start lg:overflow-y-auto">
          <div className="rounded-lg border border-line bg-surface p-3 max-lg:hidden">
            <Branches book={book} robotName={robotName} at={place} onOpen={onOpen} />
          </div>
          <NextSteps book={book} place={place} ready={ready} onGo={goTo} />
        </div>

        <div ref={cards} className="min-w-0 space-y-4 pb-[25vh]">
          {pictures && !whole3D ? (
            <button className="btn h-12 w-full justify-center" onClick={() => setWhole3D(true)}>
              <Icon name="cube" className="h-4 w-4" /> Show in 3D
            </button>
          ) : (
            !editor && overview
          )}
          <ReadySummary book={book} place={place} ready={ready} onStep={show} onMissing={() => setMissingOf({ place })} />
          {!list.length && <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">{canEdit ? "No steps yet. Edit steps to write the first one." : "No steps written here yet."}</p>}
          {early.length > 0 && (
            <section className="rounded-lg border border-line bg-surface">
              <button className="press flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold pointer-coarse:min-h-11" onClick={() => setShowFinished((v) => !v)} aria-expanded={showFinished}>
                <span className="text-fg-2">{showFinished ? "▾" : "▸"}</span>
                <span>Finished</span>
                <span className="rounded-full bg-emerald-500/15 px-1.5 text-[0.6875rem] text-emerald-600 tabular-nums">{early.length}</span>
              </button>
              {showFinished && <div className="space-y-4 border-t border-line p-3">{early.map(card)}</div>}
            </section>
          )}
          {list.filter((s) => !finished.has(s.id)).map(card)}
          {/* A sub-assembly's last card leads on to where it goes in its system. */}
          {after && sys && list.length > 0 && (
            <button className="btn h-11 w-full justify-center" onClick={() => onOpen({ systemId: sys.id, sub: null }, after.id)}>
              {`Continue in ${sys.name} →`}
            </button>
          )}
          {editing && (
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary h-10 px-4" onClick={() => setEditor({ kind: "step" })}>
                + Step
              </button>
              {branchKind && (
                <button className="btn h-10 px-4" onClick={() => setEditor({ kind: branchKind })}>
                  {`+ ${branchLabel}`}
                </button>
              )}
            </div>
          )}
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
          {editing && (
            <p className="text-xs text-subtle">
              {!sys ? "A system step stands for a whole system; its own steps are written on its page. " : !place.sub ? "A sub-assembly is a step holding some of the system's parts; its own steps are written on its page. " : ""}
              {countUnused(book, place, new Set(list.flatMap((s) => stepKeys(book, s))))}
            </p>
          )}
        </div>
      </div>

      {away && next && !editor && (
        <button onClick={() => show(next)} className="btn-primary fixed right-4 bottom-4 z-30 h-11 animate-pop px-4 shadow-lg active:scale-[0.98]">
          {away === "up" ? "↑" : "↓"} <span>{`Back to step ${list.findIndex((s) => s.id === next) + 1}`}</span>
        </button>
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
      </Suspense>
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
