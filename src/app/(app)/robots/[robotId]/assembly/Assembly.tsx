"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Branches } from "@/components/assembly/Branches";
import { LOOSE, NEW_PART } from "@/components/assembly/colors";
import { jobKey, JobName } from "@/components/assembly/JobMap";
import { MoveIt } from "@/components/assembly/MoveIt";
import type { Me } from "@/components/assembly/OnIt";
import { LoadFailed } from "@/components/dashboard/LoadFailed";
import { usePictures } from "@/components/assembly/ShotStage";
import { useLiveTicks } from "@/components/assembly/useOthersTicks";
import { usePageScroll } from "@/components/assembly/usePageScroll";
import { StepCanvas } from "@/components/assembly/StepCanvas";
import { Steps } from "@/components/assembly/Steps";
import type { SceneTools, ViewerModel } from "@/components/dashboard/ModelCanvas";
import { Dialog } from "@/components/Dialog";
import { Icon } from "@/components/ui/Icon";
import { useSame } from "@/components/ui/useSame";
import { useStoredChoice } from "@/components/ui/useStoredChoice";
import { forCopy, itemKey, splitModel, withCopies } from "@/lib/assembly/copies";
import { parsePlace, placeKey, ROBOT, subColor, systemColor, type Place } from "@/lib/assembly/groups";
import { bomKeys } from "@/lib/assembly/bomKeys";
import type { GuideOffer } from "@/lib/assembly/copyGuideSave";
import { whatOpens } from "@/lib/assembly/opens";
import { makeReadiness } from "@/lib/assembly/ready";
import { inJob, jobsOf } from "@/lib/assembly/jobs";
import { childOf, makeBook, published, subModel, wholeKeys, type Book } from "@/lib/assembly/view";
import type { AssemblyData } from "@/lib/data/assembly";

// The Assembly page (plan/assembly-guides.md, Harel 2026-11-10). Opens on the robot's own column
// (Harel, 2026-12-20: no page of system boxes any more): the robot works like a system, its steps
// normal steps or system steps that stand for a whole system. A system or sub-assembly opened
// (?at=<systemId>[:<code>]): its whole 3D across the top, then its steps as cards to scroll through,
// with the branches on their right (Harel, 2026-12-26: the original layout). A sub-assembly is made by a sub-assembly step in its system's column.
export function Assembly({
  robotId,
  robotName,
  data: sent,
  builtAt,
  canEdit,
  canTick,
  me,
  offers,
  // spread: a Prototypes entry's standalone prototypes beside its mains (Harel, 2026-12-20).
  modelUrl = `/api/robots/${robotId}/model?model=bom&spread=1`,
}: {
  robotId: string;
  robotName: string;
  data: AssemblyData;
  builtAt: string | null;
  canEdit: boolean;
  canTick: boolean;
  me?: Me; // who is looking, for "I'm on it"; none in the sandbox
  offers?: Record<string, GuideOffer>; // the pair's other robot's guide, for the places with no steps yet
  modelUrl?: string; // the /dev/assembly sandbox's made-up robot
}) {
  const params = useSearchParams();
  // A page read again sends all its data: only what changed is new, so the 3D views stay (ASM-1). Ticks and
  // "I'm on it" come as their own rows, from the press's answer and from the other phones' (useLiveTicks).
  const { data, apply, recheck } = useLiveTicks(robotId, useSame(sent));
  const book = useMemo(() => makeBook(data), [data]);
  // What can be built now is about approved steps: Claude's drafts (CAD's page holds them) don't count.
  const [seenBook, ready] = useMemo(() => {
    const seen = published(data);
    const b = seen === data ? book : makeBook(seen);
    return [b, makeReadiness(b, seen)] as const;
  }, [book, data]);
  const urlAt = useMemo(() => {
    const p = parsePlace(params.get("at"));
    const sys = p && book.systems.find((s) => s.id === p.systemId);
    return sys && (!p.sub || sys.subs.some((x) => x.code === p.sub)) ? p : ROBOT;
  }, [params, book]);
  // One job of a system's own steps (?job=<its name>, lib/assembly/jobs.ts); null: all of them.
  const askedJob = params.get("job");
  const urlJob = askedJob !== null && urlAt.systemId && !urlAt.sub && book.steps(urlAt).some((s) => s.job) && book.steps(urlAt).some((s) => inJob(s, askedJob)) ? askedJob : null;
  // Set at once on a tap, then kept in step with the address (Back, links).
  const [at, setAt] = useState<Place>(urlAt);
  const [job, setJob] = useState<string | null>(urlJob);
  const [seen, setSeen] = useState(jobKey(urlAt, urlJob));
  if (seen !== jobKey(urlAt, urlJob)) {
    setSeen(jobKey(urlAt, urlJob));
    setAt(urlAt);
    setJob(urlJob);
  }
  // Moving inside the page is the browser's own history (ASM-2): no server render, and a phone's
  // Back steps back to the place before instead of leaving the page. Next keeps useSearchParams in
  // step with pushState, so Back lands in urlAt above.
  const go = useCallback((p: Place | null, stepId?: string, inside: string | null = null) => {
    const to = p ?? ROBOT;
    setAt(to);
    setJob(inside);
    const { pathname, search } = window.location;
    const query = to.systemId ? `?at=${placeKey(to)}${inside === null ? "" : `&job=${encodeURIComponent(inside)}`}` : "";
    const url = `${pathname}${query}${stepId ? `#step-${stepId}` : ""}`;
    // The same place again (a step of it) replaces the entry rather than stacking another.
    if (query === search) window.history.replaceState(null, "", url);
    else window.history.pushState(null, "", url);
    if (!stepId) window.scrollTo({ top: 0 });
  }, []);

  const [loaded, setLoaded] = useState<ViewerModel | null | undefined>(builtAt ? undefined : null);
  // Without the parts' stock, which a tick changes: a new model starts every 3D view again.
  const rows = useSame(useMemo(() => data.parts.map(({ key, systemId, qty }) => ({ key, systemId, qty })), [data.parts]));
  const model = useMemo(() => loaded && bomKeys(loaded, rows), [loaded, rows]);
  // The model couldn't be fetched, which isn't "not exported yet": CAD would export it again for
  // nothing (audit 2026-12-24, UI-5).
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!builtAt) return;
    let cancelled = false;
    fetch(modelUrl)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      // Every copy named once, on the whole model (copies.ts).
      .then((d: { model: ViewerModel | null }) => {
        if (cancelled) return;
        setLoaded(d.model ? withCopies(d.model) : null);
        setFailed(false);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [modelUrl, builtAt, attempt]);
  const reload = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };
  const onReload = failed && !model ? reload : undefined;

  const [branches, setBranches] = useState(false);
  const [side, setSide] = useStoredChoice("assembly-branches", ["open", "folded"], "open"); // PC: folded gives the steps the width (Harel, 2026-12-26)
  const [pictures] = usePictures();
  const [whole3D, setWhole3D] = useState(false); // the top 3D, asked for on a pictures-only device
  // A part tapped in the whole view: on to its next step.
  const [jump, setJump] = useState<{ key: string; n: number } | null>(null);
  // For who plans the evening: on the robot's own column only (Harel, 2026-12-31).
  const opens = useMemo(() => (!at.systemId && ready.known ? whatOpens(seenBook, ready) : []), [at.systemId, seenBook, ready]);
  const sys = at.systemId ? book.systems.find((s) => s.id === at.systemId) : undefined;
  const jobs = useMemo(() => (at.systemId ? jobsOf(book, at.systemId) : []), [book, at.systemId]);
  const here = job === null ? undefined : jobs.find((j) => j.key === jobKey(at, job));
  const lit = useSame(useMemo(() => here && here.steps.flatMap((s) => wholeKeys(book, s)), [here, book]));
  return (
    <div className="mx-auto w-full max-w-[100rem] space-y-4 p-3 sm:p-4 lg:pr-10">
      {pictures && !whole3D ? (
        <button className="btn h-12 w-full justify-center" onClick={() => setWhole3D(true)}>
          <Icon name="cube" className="h-4 w-4" /> Show in 3D
        </button>
      ) : (
        <TopView key={placeKey(at)} model={model} onReload={onReload} book={book} data={data} at={at} lit={lit} onPart={(key) => setJump((j) => ({ key, n: (j?.n ?? 0) + 1 }))} />
      )}
      {/* Phones: where you are, and the branches behind a button. */}
      <div className="sticky top-[var(--topbar-h)] z-20 -mx-3 flex items-center gap-2 border-b border-line bg-bg/95 px-3 py-2 backdrop-blur lg:hidden">
        <nav className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto text-sm whitespace-nowrap">
          <button className={`press pointer-coarse:min-h-9 ${sys ? "text-muted hover:text-fg" : "font-semibold text-fg"}`} onClick={() => go(null)}>
            {robotName}
          </button>
          {sys && (
            <>
              <span className="text-subtle">›</span>
              <button className={`press pointer-coarse:min-h-9 ${at.sub || here ? "text-muted hover:text-fg" : "font-semibold text-fg"}`} onClick={() => go({ systemId: sys.id, sub: null })}>
                {sys.name}
              </button>
            </>
          )}
          {sys && at.sub && (
            <>
              <span className="text-subtle">›</span>
              <span className="font-semibold text-fg">{book.subName(sys.id, at.sub)}</span>
            </>
          )}
          {here && (
            <>
              <span className="text-subtle">›</span>
              <JobName job={here} book={book} className="font-semibold text-fg" />
            </>
          )}
        </nav>
        <button className="btn h-9 shrink-0 px-3 text-sm" onClick={() => setBranches(true)}>
          Branches
        </button>
      </div>
      <Dialog open={branches} onClose={() => setBranches(false)} title="Branches" sheet compact>
        <Branches
          book={book}
          ready={ready}
          robotName={robotName}
          at={at}
          job={job}
          onOpen={(p, j) => {
            setBranches(false);
            go(p, undefined, j);
          }}
        />
      </Dialog>
      <div className={`gap-5 lg:grid ${side === "open" ? "lg:grid-cols-[minmax(0,1fr)_18.75rem]" : "lg:grid-cols-[minmax(0,1fr)_2.5rem]"}`}>
        <Steps
          key={jobKey(at, job)}
          jobs={jobs}
          job={job}
          robotId={robotId}
          robotName={robotName}
          book={book}
          data={data}
          page={data}
          onLive={apply}
          recheck={recheck}
          ready={ready}
          opens={opens}
          place={at}
          model={model}
          onReload={onReload}
          canEdit={canEdit}
          canTick={canTick}
          onOpen={go}
          jump={jump}
          me={me}
          offer={offers?.[at.systemId ?? "robot"]}
        />
        {side === "open" ? (
          <aside className="sticky top-[calc(var(--topbar-h)+1rem)] max-h-[calc(100vh-var(--topbar-h)-2rem)] self-start overflow-y-auto rounded-lg border border-line bg-surface p-3 max-lg:hidden">
            <Branches book={book} ready={ready} robotName={robotName} at={at} job={job} onOpen={(p, j) => go(p, undefined, j)} onFold={() => setSide("folded")} />
          </aside>
        ) : (
          <button
            type="button"
            onClick={() => setSide("open")}
            aria-expanded={false}
            title="Show branches"
            className="press sticky top-[calc(var(--topbar-h)+1rem)] flex w-10 flex-col items-center gap-2 self-start rounded-lg border border-line bg-surface py-3 text-muted hover:bg-raised hover:text-fg max-lg:hidden"
          >
            <Icon name="chevron" className="h-4 w-4 rotate-180" />
            <span className="label [writing-mode:vertical-rl]">Branches</span>
          </button>
        )}
      </div>
    </div>
  );
}

// The whole view: the robot coloured by system, an opened system by sub-assembly, an opened
// sub-assembly in Onshape's colours. Hovering a part names its system or sub-assembly (the colours
// stay: Harel, 2026-12-20); a click goes to the part's next step. An opened job's parts are orange.
function TopView({
  model,
  onReload,
  book,
  data,
  at,
  lit,
  onPart,
}: {
  model: ViewerModel | null | undefined;
  onReload?: () => void; // set when the model couldn't be fetched
  book: Book;
  data: AssemblyData;
  at: Place;
  lit?: string[]; // the opened job's parts
  onPart: (key: string) => void; // a part tapped, to find its step
}) {
  const box = useRef<HTMLElement>(null);
  usePageScroll(box);
  const [look, setLook] = useState<"assembly" | "cad">("assembly");
  const [hover, setHover] = useState<string | null>(null); // the hovered part's key
  const [tools, setTools] = useState<SceneTools | null>(null);
  const keys = useSame(useMemo(() => (at.systemId ? book.keys(at) : null), [at, book]));
  // In a system or sub-assembly each copy is drawn on its own, so a copy shows the sub-assembly it's
  // in and a tap finds its own step; the robot stays one mesh per part (thousands of copies).
  const shown = useMemo(() => (model && keys ? splitModel(subModel(model, keys, at.systemId)) : model), [model, keys, at.systemId]);
  const inSub = !!at.sub;
  const sysIndex = useMemo(() => new Map(book.systems.map((s, i) => [s.id, i])), [book]);
  // A part's colour here: its system's (robot), its sub-assembly's (a system), none (a sub-assembly).
  const colorOf = useCallback(
    (key: string): string | null => {
      const child = childOf(book, at, key);
      if (!child?.systemId) return null;
      return child.sub ? subColor(child.sub) : systemColor(sysIndex.get(child.systemId) ?? 0);
    },
    [book, at, sysIndex],
  );
  const colors = useMemo(() => {
    const on = lit && new Map(lit.map((k) => [k, NEW_PART]));
    return new Map((shown?.placements ?? []).map((p) => [p.k, on ? (forCopy(on, p.k) ?? LOOSE) : (colorOf(p.k) ?? LOOSE)]));
  }, [shown, colorOf, lit]);
  const childName = useCallback(
    (key: string) => {
      const child = childOf(book, at, key);
      if (!child?.systemId) return null;
      return child.sub ? book.subName(child.systemId, child.sub) : book.systemName(child.systemId);
    },
    [book, at],
  );
  const names = useMemo(() => {
    const partName = new Map(data.parts.map((p) => [p.key, p.name]));
    const m = new Map<string, string>();
    for (const { k } of shown?.placements ?? []) {
      const name = partName.get(itemKey(k)) ?? "";
      const c = childName(k);
      m.set(k, c ? `${c} · ${name}` : name);
    }
    return m;
  }, [data.parts, shown, childName]);
  const onPick = useCallback((key: string | null) => key && onPart(key), [onPart]);
  const hoveredName = hover ? childName(hover) : null;
  const mode = inSub || look === "cad" ? "cad" : "status";

  return (
    <section ref={box} className="relative h-[42vh] min-h-72 overflow-hidden rounded-lg border border-line bg-surface lg:h-[48vh]">
      {shown ? (
        <StepCanvas model={shown} colors={colors} mode={mode} names={names} onPick={onPick} onHover={setHover} onTools={setTools} />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted">
          {onReload ? <LoadFailed onRetry={onReload} /> : shown === undefined ? "Loading the 3D view…" : "The 3D view shows here once the robot's 3D model is exported (Update 3D model on the robot page)."}
        </div>
      )}
      {!inSub && (
        <div className="absolute top-3 left-3 z-10 flex rounded-md border border-line bg-surface/95 p-0.5 text-xs font-semibold shadow-sm backdrop-blur">
          {(["assembly", "cad"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setLook(v)}
              className={`press rounded px-2.5 py-1 pointer-coarse:min-h-9 ${look === v ? "bg-accent text-white" : "text-fg-2 hover:bg-raised"}`}
            >
              {v === "assembly" ? "Assembly" : "CAD colours"}
            </button>
          ))}
        </div>
      )}
      {at.systemId && shown && <MoveIt tools={tools} />}
      {hover && hoveredName && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex items-center gap-2 rounded-md border border-line bg-surface/95 px-2.5 py-1.5 text-sm shadow-sm backdrop-blur">
          <span className="h-3 w-3 rounded-full" style={{ background: colorOf(hover) ?? LOOSE }} />
          <span className="font-semibold">{hoveredName}</span>
          <span className="text-muted">· click for its step</span>
        </div>
      )}
    </section>
  );
}
