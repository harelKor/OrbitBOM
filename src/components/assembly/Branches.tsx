"use client";

import { useEffect, useRef, useState } from "react";
import { useLang } from "@/components/shell/Hebrew";
import { Icon } from "@/components/ui/Icon";
import { placeKey, ROBOT, subColor, type Place } from "@/lib/assembly/groups";
import { standsFor, stepTitle, type Book } from "@/lib/assembly/view";
import type { AssemblyStep } from "@/lib/data/assembly";
import { Progress } from "./Progress";

// `sel` when no step is open: the place's whole view.
export const WHOLE = "whole";
// The open place's steps: which one shows, and how to show another.
export type Path = { sel: string; show: (id: string) => void; isDone: (s: AssemblyStep) => boolean };

// The branches (Harel, 2026-11-10): the robot, its systems down a line, and each system's
// sub-assemblies branching off it, like a version tree: systems are built side by side by different
// students. A tap on any row goes there. The robot is a branch like the others, with its own steps
// (Harel, 2026-12-20). With `path`, the branch you're in opens into its steps, numbered in build order,
// a sub-assembly being one of them (Harel, 2026-12-26: "only inside the system/subsystem you have a
// more direct path"). One row is lit: the step that shows, or the place when it's the whole view.
export function Branches({ book, robotName, at, onOpen, path }: { book: Book; robotName: string; at: Place; onOpen: (p: Place | null, stepId?: string) => void; path?: Path }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(at.systemId ? [at.systemId] : []));
  const toggle = (id: string) =>
    setOpen((o) => {
      const next = new Set(o);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const whole = !path || path.sel === WHOLE;
  const is = (p: Place) => placeKey(at) === placeKey(p);
  const to = (p: Place) => (is(p) && path ? path.show(WHOLE) : onOpen(p.systemId ? p : null));
  // The lit row, in view when the tree is taller than the screen.
  const box = useRef<HTMLElement>(null);
  const sel = path?.sel;
  useEffect(() => {
    if (sel) box.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const subRow = (systemId: string, x: { code: string; name: string }) => {
    const p = { systemId, sub: x.code };
    return (
      <li key={x.code} className="relative pt-1 pl-4">
        <span className="absolute top-[17px] left-0 h-0.5 w-3 bg-line" />
        <Row here={is(p) && whole} trail={is(p)} dot={subColor(x.code)} onClick={() => to(p)}>
          <span translate="no" className="min-w-0 flex-1 truncate">{x.name}</span>
          <Progress {...book.progress(p)} />
        </Row>
        {path && is(p) && <Steps book={book} place={p} at={at} path={path} onOpen={onOpen} />}
      </li>
    );
  };

  const robotSteps = path && is(ROBOT) ? book.steps(ROBOT) : [];
  return (
    <section ref={box}>
      {path && <h2 className="label mb-2">Branches</h2>}
      <Row here={is(ROBOT) && whole} trail onClick={() => to(ROBOT)}>
        <span translate="no" className="min-w-0 flex-1 truncate font-semibold">{robotName}</span>
        <Progress {...book.progress(ROBOT)} />
      </Row>
      <ol className="relative ml-[13px] border-l-2 border-line">
        {book.systems.map((s) => {
          const sysPlace = { systemId: s.id, sub: null };
          const inside = at.systemId === s.id;
          const unfolded = open.has(s.id) || inside;
          const stepped = new Set(path && inside ? book.steps(sysPlace).flatMap((x) => (x.kind === "sub" && x.subRef ? [x.subRef] : [])) : []);
          const listed = s.subs.filter((x) => !stepped.has(x.code)); // the rest are steps of the path
          return (
            <li key={s.id} className="relative pt-1.5 pl-4">
              {/* the branch off the trunk */}
              <span className="absolute top-[19px] left-0 h-0.5 w-3 bg-line" />
              <Row here={is(sysPlace) && whole} trail={inside} onClick={() => to(sysPlace)}>
                <span translate="no" className="min-w-0 flex-1 truncate font-semibold">{s.name}</span>
                <Progress {...book.progress(sysPlace)} />
              </Row>
              {path && inside && <Steps book={book} place={sysPlace} at={at} path={path} onOpen={onOpen} />}
              {listed.length > 0 && (
                <>
                  {!inside && (
                    <button onClick={() => toggle(s.id)} className="press ml-1.5 text-[0.6875rem] text-subtle hover:text-fg pointer-coarse:min-h-8" aria-expanded={unfolded}>
                      {unfolded ? "▾" : "▸"} {listed.length} sub-assembl{listed.length === 1 ? "y" : "ies"}
                    </button>
                  )}
                  {unfolded && <ol className="relative mt-0.5 ml-[9px] border-l-2 border-line">{listed.map((x) => subRow(s.id, x))}</ol>}
                </>
              )}
            </li>
          );
        })}
      </ol>
      {path && robotSteps.length > 0 && (
        <div className="mt-3 border-t border-line pt-3">
          <h2 className="label mb-1">Putting the robot together</h2>
          <Steps book={book} place={ROBOT} at={at} path={path} onOpen={onOpen} flush />
        </div>
      )}
    </section>
  );
}

// A place's steps in build order. A sub-assembly's step holds that sub-assembly's own steps once
// you're in it; its arrow goes in.
function Steps({ book, place, at, path, onOpen, flush = false }: { book: Book; place: Place; at: Place; path: Path; onOpen: (p: Place, stepId?: string) => void; flush?: boolean }) {
  const lang = useLang();
  const list = book.steps(place);
  const here = placeKey(place) === placeKey(at);
  if (!list.length) return null;
  return (
    <ol className={flush ? "" : "mt-1 ml-[9px] border-l-2 border-accent/50 pl-1.5"} aria-label="Steps">
      {list.map((s, i) => {
        const inner = standsFor(s);
        const inIt = !!inner && placeKey(inner) === placeKey(at);
        const lit = here ? path.sel === s.id : inIt && path.sel === WHOLE;
        const name = stepTitle(book, s, lang);
        const count = inner ? book.progress(inner) : null;
        return (
          <li key={s.id}>
            <div className={`flex items-center rounded-md ${lit ? "bg-accent/15 text-fg ring-2 ring-accent ring-inset" : "text-fg-2 hover:bg-raised hover:text-fg"}`}>
              <button
                type="button"
                onClick={() => (here ? path.show(s.id) : inIt ? path.show(WHOLE) : onOpen(place, s.id))}
                aria-current={lit ? "step" : undefined}
                className="press flex min-w-0 flex-1 items-center gap-2 px-1.5 py-1 text-left text-sm pointer-coarse:min-h-10"
              >
                <StepMark small done={here ? path.isDone(s) : book.done(s)} critical={s.critical} draft={s.draft}>{i + 1}</StepMark>
                {inner?.sub && <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: subColor(inner.sub) }} />}
                <span translate="no" dir="auto" className={`line-clamp-2 min-w-0 flex-1 leading-tight ${lit || inIt ? "font-semibold text-fg" : ""}`}>{name}</span>
                {s.draft && <span className="shrink-0 rounded bg-amber-500/15 px-1.5 text-[0.6875rem] font-semibold text-amber-600">Draft</span>}
                {count && <Progress {...count} />}
              </button>
              {inner && !inIt && (
                <button type="button" onClick={() => onOpen(inner)} aria-label={`Open ${name}`} title={`Open ${name}`} className="press flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-subtle hover:text-fg pointer-coarse:h-10 pointer-coarse:w-9">
                  <Icon name="chevron" className="h-4 w-4" />
                </button>
              )}
            </div>
            {inIt && <Steps book={book} place={inner} at={at} path={path} onOpen={onOpen} />}
          </li>
        );
      })}
    </ol>
  );
}

// A step's number, or its tick.
export function StepMark({ done, critical, draft, small = false, children }: { done: boolean; critical: boolean; draft?: boolean; small?: boolean; children: React.ReactNode }) {
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${small ? "h-6 w-6" : "h-7 w-7"} ${done ? "bg-emerald-500 text-white" : draft ? "border-2 border-dashed border-amber-500 text-fg" : critical ? "bg-rose-500/15 text-rose-600" : "bg-raised text-fg"}`}>
      {done ? "✓" : children}
    </span>
  );
}

function Row({ here, trail = false, dot, onClick, children }: { here: boolean; trail?: boolean; dot?: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-current={here ? "location" : undefined}
      className={`press relative flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm pointer-coarse:min-h-10 ${
        here ? "bg-accent/15 text-fg ring-2 ring-accent" : trail ? "text-fg hover:bg-raised" : "text-fg-2 hover:bg-raised hover:text-fg"
      }`}
    >
      <span
        className={`h-3 w-3 shrink-0 rounded-full border-2 ${here ? "border-accent bg-accent" : trail ? "border-accent bg-surface" : "border-line-strong bg-surface"}`}
        style={dot && !here ? { background: dot, borderColor: dot } : undefined}
      />
      {children}
    </button>
  );
}
