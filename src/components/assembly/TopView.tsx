"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LoadFailed } from "@/components/dashboard/LoadFailed";
import type { SceneTools, ViewerModel } from "@/components/dashboard/ModelCanvas";
import { useLang } from "@/components/shell/Hebrew";
import { Icon } from "@/components/ui/Icon";
import { useSame } from "@/components/ui/useSame";
import { itemCopy, itemKey, splitModel } from "@/lib/assembly/copies";
import { subColor, systemColor, type Place } from "@/lib/assembly/groups";
import type { Readiness } from "@/lib/assembly/ready";
import { beatsOf, byStep, stepOfCopies, type Beat } from "@/lib/assembly/timeline";
import { childOf, stepTitle, subModel, type Book } from "@/lib/assembly/view";
import type { AssemblyData } from "@/lib/data/assembly";
import { LOOSE, NEW_PART } from "./colors";
import { MoveIt } from "./MoveIt";
import { calm } from "./ShotStage";
import { StepCanvas } from "./StepCanvas";
import { usePageScroll } from "./usePageScroll";

type Props = {
  model: ViewerModel | null | undefined;
  onReload?: () => void; // set when the model couldn't be fetched
  book: Book; // without Claude's drafts
  data: AssemblyData;
  ready: Readiness;
  at: Place;
  onPart: (key: string, to?: Beat) => void; // a part tapped; `to`: the step that puts it in
};

// The whole view over the robot's column or a system's. With steps written it shows the robot being built
// (BuildView); without any, the robot coloured by system and a system by sub-assembly.
export function TopView(p: Props) {
  const box = useRef<HTMLElement>(null);
  usePageScroll(box);
  const { beats, done } = useMemo(() => beatsOf(p.book, p.at), [p.book, p.at]);
  const keys = useSame(useMemo(() => (p.at.systemId ? p.book.keys(p.at) : null), [p.at, p.book]));
  const own = useMemo(() => (p.model && keys ? subModel(p.model, keys, p.at.systemId) : p.model), [p.model, keys, p.at.systemId]);
  return (
    <section ref={box} className="relative h-[42vh] min-h-72 overflow-hidden rounded-lg border border-line bg-surface lg:h-[48vh]">
      {!own ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted">
          {p.onReload ? <LoadFailed onRetry={p.onReload} /> : own === undefined ? "Loading the 3D view…" : "The 3D view shows here once the robot's 3D model is exported (Update 3D model on the robot page)."}
        </div>
      ) : beats.length ? (
        <BuildView {...p} model={own} beats={beats} done={done} />
      ) : (
        <GroupView {...p} model={own} />
      )}
    </section>
  );
}

const LOOKS = { build: "Build", assembly: "Assembly", cad: "CAD colours" };
function Looks<T extends keyof typeof LOOKS>({ looks, look, onLook }: { looks: readonly T[]; look: T; onLook: (v: T) => void }) {
  return (
    <div className="absolute top-3 left-3 z-10 flex rounded-md border border-line bg-surface/95 p-0.5 text-xs font-semibold shadow-sm backdrop-blur">
      {looks.map((v) => (
        <button key={v} onClick={() => onLook(v)} className={`press rounded px-2.5 py-1 pointer-coarse:min-h-9 ${look === v ? "bg-accent text-white" : "text-fg-2 hover:bg-raised"}`}>
          {LOOKS[v]}
        </button>
      ))}
    </div>
  );
}

// The robot filling in (plan/assembly-build-map.md, Harel 2027-01-01): what is built as it is, what can be
// built now orange, the rest a blue plan. The bar under it goes through the whole build, past and future,
// and back to now. A press on a part opens its step.
function BuildView({ model, book, data, ready, at, onPart, beats, done }: Props & { model: ViewerModel; beats: Beat[]; done: number }) {
  const lang = useLang();
  const [look, setLook] = useState<"build" | "cad">("build");
  const [tools, setTools] = useState<SceneTools | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [t, setT] = useState<number | null>(null); // how many steps are in; null: now
  const [playing, setPlaying] = useState(false);
  // Only what the steps hold makes a new model, never a tick.
  const steps = useSame(useMemo(() => stepOfCopies(book, beats, model), [book, beats, model]));
  const shown = useMemo(() => byStep(model, steps), [model, steps]);
  const beatOf = useMemo(() => new Map(beats.map((b) => [b.step.id, b])), [beats]);
  const now = useSame(useMemo(() => (ready.known ? ready.place(at).now.filter((x) => !x.more).map((x) => x.step.id) : []), [ready, at]));

  useEffect(() => {
    if (!tools) return;
    let off = false;
    tools.planLeftOut(true);
    tools.setInset({ top: 0, right: 0, bottom: 64, left: 0 }); // the time bar
    void tools.whenLoaded().then(() => !off && setLoaded(true));
    return () => {
      off = true;
    };
  }, [tools, shown]);

  // What is in, and what is going in, at this moment.
  const upTo = t ?? done;
  const parts = useSame(useMemo(() => [...new Set(shown.placements.map((p) => p.k))], [shown]));
  const { left, colors } = useMemo(() => {
    const built = new Set(beats.slice(0, upTo).map((b) => b.step.id));
    const hot = new Set(t === null ? now : upTo > 0 ? [beats[upTo - 1].step.id] : []);
    const left: string[] = [];
    const colors = new Map<string, string>();
    for (const k of parts) {
      const step = itemCopy(k);
      if (step && hot.has(step)) colors.set(k, NEW_PART);
      // A part no step holds goes in with the last one.
      else if (step ? !built.has(step) : upTo < beats.length) left.push(k);
    }
    return { left, colors };
  }, [beats, now, parts, t, upTo]);
  const plain = look === "cad";
  useEffect(() => {
    if (tools && loaded) tools.leaveOut(plain ? [] : left);
  }, [tools, loaded, left, plain]);

  // The whole build in about half a minute, each step long enough to be seen.
  useEffect(() => {
    if (!playing) return;
    const wait = Math.min(900, Math.max(140, 28_000 / beats.length));
    const timer = setTimeout(() => {
      if (upTo >= beats.length) setPlaying(false);
      else setT(upTo + 1);
    }, wait);
    return () => clearTimeout(timer);
  }, [playing, upTo, beats.length]);
  const play = () => {
    if (playing) return setPlaying(false);
    setLook("build");
    // From the beginning; from where the slider stands when it was moved.
    if (t === null || t >= beats.length) setT(0);
    setPlaying(!calm());
  };

  const names = useMemo(() => {
    const partName = new Map(data.parts.map((p) => [p.key, p.name]));
    return new Map(parts.map((k) => [k, partName.get(itemKey(k)) ?? ""]));
  }, [data.parts, parts]);
  const onPick = useCallback((key: string | null) => key && onPart(itemKey(key), beatOf.get(itemCopy(key) ?? "")), [onPart, beatOf]);
  // The input's own thumb is 16 px wide: its middle goes from half of that to the same at the other end.
  const along = (n: number) => `calc(${(n / beats.length) * 100}% + ${8 - (n / beats.length) * 16}px)`;
  const going = t !== null && t > 0 ? beats[t - 1] : null;
  const over = hover ? beatOf.get(itemCopy(hover) ?? "") : undefined;
  const nameOf = (b: Beat) => {
    const where = b.place.sub ? book.subName(b.place.systemId!, b.place.sub) : b.place.systemId && !at.systemId ? book.systemName(b.place.systemId) : null;
    return (
      <span translate="no" dir="auto" className="min-w-0 truncate">
        {where && <span className="text-muted">{where} · </span>}
        <span className="font-semibold">{stepTitle(book, b.step, lang)}</span>
      </span>
    );
  };
  return (
    <>
      <StepCanvas model={shown} colors={colors} mode={plain ? "cad" : "build"} names={names} onPick={onPick} onHover={setHover} onTools={setTools} />
      <Looks looks={["build", "cad"]} look={look} onLook={setLook} />
      {at.systemId && <MoveIt tools={tools} className="bottom-20" />}
      {over && (
        <div className="pointer-events-none absolute bottom-19 left-3 z-10 flex max-w-[80%] items-center gap-2 rounded-md border border-line bg-surface/95 px-2.5 py-1.5 text-sm shadow-sm backdrop-blur">
          {nameOf(over)}
          <span className="shrink-0 text-muted">· click for its step</span>
        </div>
      )}
      <div className={`absolute inset-x-0 bottom-0 z-10 flex items-center gap-3 border-t border-line bg-surface/90 px-3 py-2 backdrop-blur ${plain ? "hidden" : ""}`}>
        <button type="button" onClick={play} aria-label={playing ? "Pause" : "Play"} title="See it built, step by step" className="press flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-white active:scale-[0.98]">
          <Icon name={playing ? "pause" : "play"} className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex h-5 items-center gap-2 text-sm">
            {going ? (
              <>
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: NEW_PART }} />
                {nameOf(going)}
              </>
            ) : t === null ? (
              <span className="flex min-w-0 items-center gap-2">
                <span className="font-semibold">Now</span>
                {now.length > 0 && (
                  <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: NEW_PART }} />
                    <span className="truncate">Can be built now</span>
                  </span>
                )}
              </span>
            ) : (
              <span className="font-semibold">Start</span>
            )}
            <span className="ml-auto shrink-0 text-xs text-muted tabular-nums">{`${upTo}/${beats.length}`}</span>
          </div>
          <div className="relative flex h-5 items-center pointer-coarse:h-7">
            <input
              type="range"
              min={0}
              max={beats.length}
              value={upTo}
              aria-label="Steps built"
              onChange={(e) => {
                const n = Number(e.target.value);
                setPlaying(false);
                setT(n === done ? null : n);
              }}
              className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
            />
            <span aria-hidden className="h-1.5 w-full overflow-hidden rounded-full bg-line outline-offset-4 peer-focus-visible:outline-2 peer-focus-visible:outline-accent">
              <span className="block h-full rounded-full bg-accent" style={{ width: along(upTo) }} />
            </span>
            <span aria-hidden className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-1/2 rounded-full border-2 border-surface bg-accent shadow" style={{ left: along(upTo) }} />
            {/* Where the build is now. */}
            {t !== null && <span aria-hidden className="pointer-events-none absolute top-1/2 h-3.5 w-1 -translate-1/2 rounded-full bg-emerald-500" style={{ left: along(done) }} />}
          </div>
        </div>
        {t !== null && (
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setT(null);
            }}
            className="btn h-10 shrink-0 px-3 text-sm"
          >
            Now
          </button>
        )}
      </div>
    </>
  );
}

// Nothing written yet: the robot coloured by system, a system by sub-assembly, a sub-assembly in Onshape's
// colours. Hovering a part names its system or sub-assembly (the colours stay: Harel, 2026-12-20).
function GroupView({ model, book, data, at, onPart }: Props & { model: ViewerModel }) {
  const [look, setLook] = useState<"assembly" | "cad">("assembly");
  const [hover, setHover] = useState<string | null>(null); // the hovered part's key
  const [tools, setTools] = useState<SceneTools | null>(null);
  // In a system or sub-assembly each copy is drawn on its own, so a copy shows the sub-assembly it's
  // in; the robot stays one mesh per part (thousands of copies).
  const shown = useMemo(() => (at.systemId ? splitModel(model) : model), [model, at.systemId]);
  const sysIndex = useMemo(() => new Map(book.systems.map((s, i) => [s.id, i])), [book]);
  const colorOf = useCallback(
    (key: string): string | null => {
      const child = childOf(book, at, key);
      if (!child?.systemId) return null;
      return child.sub ? subColor(child.sub) : systemColor(sysIndex.get(child.systemId) ?? 0);
    },
    [book, at, sysIndex],
  );
  const colors = useMemo(() => new Map(shown.placements.map((p) => [p.k, colorOf(p.k) ?? LOOSE])), [shown, colorOf]);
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
    return new Map(
      shown.placements.map(({ k }) => {
        const name = partName.get(itemKey(k)) ?? "";
        const c = childName(k);
        return [k, c ? `${c} · ${name}` : name];
      }),
    );
  }, [data.parts, shown, childName]);
  const onPick = useCallback((key: string | null) => key && onPart(key), [onPart]);
  const hoveredName = hover ? childName(hover) : null;
  return (
    <>
      <StepCanvas model={shown} colors={colors} mode={at.sub || look === "cad" ? "cad" : "status"} names={names} onPick={onPick} onHover={setHover} onTools={setTools} />
      {!at.sub && <Looks looks={["assembly", "cad"]} look={look} onLook={setLook} />}
      {at.systemId && <MoveIt tools={tools} />}
      {hover && hoveredName && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex items-center gap-2 rounded-md border border-line bg-surface/95 px-2.5 py-1.5 text-sm shadow-sm backdrop-blur">
          <span className="h-3 w-3 rounded-full" style={{ background: colorOf(hover) ?? LOOSE }} />
          <span translate="no" className="font-semibold">{hoveredName}</span>
          <span className="text-muted">· click for its step</span>
        </div>
      )}
    </>
  );
}
