"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { Dialog } from "@/components/Dialog";
import { useLang } from "@/components/shell/Hebrew";
import { Icon } from "@/components/ui/Icon";
import { Segmented } from "@/components/ui/Segmented";
import { placeKey, subColor, systemColor, type Place } from "@/lib/assembly/groups";
import { passes, partRows, sectionKey, sectionsOf, stageOf, type Filter, type PartRow, type Section, type Stage, type StepRows } from "@/lib/assembly/partsList";
import { byWhere, whereText, type Need, type Readiness } from "@/lib/assembly/ready";
import { stepTitle, type Book } from "@/lib/assembly/view";
import type { AssemblyStep } from "@/lib/data/assembly";
import { Thumb } from "./PartSearch";
import { Due, today } from "./ReadyLine";
import { StepRobotButton } from "./RobotCount";

// Every part under the step that takes it: what's here, what's missing and how far along it is (Harel,
// 2026-12-26: "see easily which parts are missing for where, and what stage they are on and access them
// directly"). In place of the Kit list, Parts and What's missing windows.

const COLOR: Record<Stage, string> = { 0: "bg-rose-500", 1: "bg-amber-500", 2: "bg-amber-500", 3: "bg-emerald-500", 4: "bg-purple-500" };
const TEXT: Record<Stage, string> = { 0: "text-rose-600", 1: "text-amber-600", 2: "text-amber-600", 3: "text-emerald-600", 4: "text-purple-600" };

export type ListTarget = { filter: Filter; step?: AssemblyStep };

export function PartsList({
  book,
  ready,
  place,
  title,
  target,
  canWork,
  onGo,
  onClose,
}: {
  book: Book;
  ready: Readiness;
  place: Place;
  title: string; // the system's or the robot's name
  target: ListTarget; // what it opens on
  canWork: boolean;
  onGo: (p: Place, stepId: string) => void;
  onClose: () => void;
}) {
  const lang = useLang();
  const sections = useMemo(() => sectionsOf(book, ready, place), [book, ready, place]);
  const [filter, setFilter] = useState<Filter>(target.filter);
  const [view, setView] = useState<"steps" | "where">("steps");
  const [query, setQuery] = useState("");
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const list = useRef<HTMLDivElement>(null);
  const words = query.trim().toLowerCase().split(/\s+/);
  const found = (n: Need) => words.every((w) => `${n.part.name} ${n.part.number ?? ""}`.toLowerCase().includes(w));
  const every = useMemo(() => partRows(sections), [sections]);
  const counts = { all: every.length, missing: 0, here: 0, robot: 0 };
  for (const { need } of every) for (const f of ["missing", "here", "robot"] as const) if (passes(need, f)) counts[f]++;

  const nameOf = (p: Place) => (p.sub && p.systemId ? book.subName(p.systemId, p.sub) : p.systemId ? book.systemName(p.systemId) : title);
  const colorOf = (p: Place) => (p.sub ? subColor(p.sub) : p.systemId && !place.systemId ? systemColor(book.systems.findIndex((s) => s.id === p.systemId)) : "var(--color-accent)");
  const shown = sections.flatMap((s) => {
    const steps = s.steps.flatMap((x) => {
      const rows = x.rows.filter((n) => passes(n, filter) && found(n));
      return rows.length ? [{ ...x, rows }] : [];
    });
    return steps.length ? [{ ...s, steps }] : [];
  });
  const go = (id: string) => list.current?.querySelector(`[data-part-list="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  // Opened from a step, or in a sub-assembly: at its place in the list.
  const { step } = target;
  const first = step ? step.id : place.sub ? placeKey(place) : null;
  const firstIn = step ? sectionKey(book, step) : null;
  useEffect(() => {
    if (!first) return;
    const at = (id: string | null) => (id ? list.current?.querySelector(`[data-part-list="${CSS.escape(id)}"]`) : null);
    const t = setTimeout(() => (at(first) || at(firstIn))?.scrollIntoView({ block: "start" }), 60);
    return () => clearTimeout(t);
  }, [first, firstIn]);
  const visit = (p: Place, id: string) => {
    onClose();
    onGo(p, id);
  };
  const fold = (key: string) =>
    setFolded((f) => {
      const next = new Set(f);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const missingIn = (s: Section) => s.steps.reduce((n, x) => n + x.rows.filter((r) => r.short > 0).length, 0);
  const total = Math.max(1, counts.all);

  return (
    <Dialog
      open
      onClose={onClose}
      sheet
      width="w-[min(76rem,calc(100vw-2rem))]"
      title={
        <>
          <span>Parts list</span>{" "}
          <span translate="no" className="font-normal text-muted">
            {title}
          </span>
        </>
      }
    >
      <div ref={list}>
        {/* All of it in one bar, and the same colours to filter by. */}
        <div className="mb-3 flex h-3 gap-0.5 overflow-hidden rounded-full bg-raised">
          {([["robot", 4], ["here", 3], ["missing", 1]] as const).map(([f, c]) => counts[f] > 0 && <span key={f} className={`h-full transition-[width] duration-300 ${COLOR[c]}`} style={{ width: `${(counts[f] / total) * 100}%` }} />)}
        </div>
        <div className="sticky top-14 z-[1] -mx-5 mb-4 flex flex-wrap items-center gap-2 border-b border-line bg-surface px-5 pb-3 max-sm:-mx-4 max-sm:px-4">
          <div className="grid w-full grid-cols-4 gap-1.5 sm:w-auto sm:gap-2" role="radiogroup" aria-label="Show parts">
            {([["all", "All", null], ["missing", "Missing", 1], ["here", "Here", 3], ["robot", "In Robot", 4]] as const).map(([f, label, c]) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={filter === f}
                onClick={() => setFilter(f)}
                className={`press flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-1 py-1 max-sm:flex-col-reverse max-sm:gap-0 max-sm:text-xs text-sm font-semibold transition-colors sm:px-3 ${filter === f ? "border-accent bg-accent text-white" : "border-line-strong hover:bg-raised"}`}
              >
                {c !== null && <span className={`h-2.5 w-2.5 shrink-0 rounded-full max-sm:hidden ${COLOR[c]}`} />}
                <span className="truncate">{label}</span>
                <span className={`tabular-nums ${filter === f ? "text-white/80" : "text-muted"}`}>{counts[f]}</span>
              </button>
            ))}
          </div>
          <input type="search" className="input h-10 min-w-0 flex-1 sm:min-w-48" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search parts" />
          <Segmented label="Group by" value={view} onChange={setView} options={[{ value: "steps", label: "By step" }, { value: "where", label: "By where it is" }]} />
        </div>

        {view === "where" ? (
          <ByWhere rows={every.filter((r) => passes(r.need, filter) && found(r.need))} canWork={canWork} nameOf={nameOf} colorOf={colorOf} onGo={visit} />
        ) : (
          <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-6">
            <nav className="max-lg:hidden" aria-label="Sections">
              <ul className="sticky top-32 space-y-0.5">
                {shown.map((s) => {
                  const key = placeKey(s.place);
                  const short = missingIn(sections.find((x) => placeKey(x.place) === key)!);
                  return (
                    <li key={key}>
                      <button type="button" onClick={() => go(key)} className="press flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-raised">
                        <span className="h-3 w-3 shrink-0 rounded" style={{ background: colorOf(s.place) }} />
                        <span translate="no" className="min-w-0 flex-1 truncate font-medium">{nameOf(s.place)}</span>
                        <Short n={short} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </nav>
            <div className="min-w-0 space-y-5">
              {shown.map((s) => {
                const key = placeKey(s.place);
                const open = !folded.has(key);
                return (
                  <section key={key} data-part-list={key} className="scroll-mt-32 rounded-xl border border-line max-sm:scroll-mt-44">
                    <button type="button" onClick={() => fold(key)} aria-expanded={open} className="press flex min-h-12 w-full items-center gap-2.5 px-3 py-2 text-left">
                      <span className="h-5 w-1.5 shrink-0 rounded-full" style={{ background: colorOf(s.place) }} />
                      <h3 translate="no" className="min-w-0 truncate text-lg font-semibold">{nameOf(s.place)}</h3>
                      <Short n={missingIn(s)} words />
                      <span className="flex-1" />
                      <Icon name="chevron" className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? "rotate-90" : ""}`} />
                    </button>
                    {open && s.steps.map((x, i) => <StepGroup key={x.step?.id ?? i} group={x} title={x.step ? stepTitle(book, x.step, lang) : null} canWork={canWork} onGo={x.step ? () => visit({ systemId: x.step!.systemId, sub: x.step!.subCode }, x.step!.id) : null} />)}
                  </section>
                );
              })}
              {!shown.length && <Nothing missing={filter === "missing" && !query} />}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}

const Nothing = ({ missing }: { missing: boolean }) => <p className={`rounded-xl border border-dashed border-line p-8 text-center ${missing ? "font-semibold text-emerald-600" : "text-muted"}`}>{missing ? "Every part is here." : "No parts match."}</p>;

function Short({ n, words = false }: { n: number; words?: boolean }) {
  if (!n) return null;
  return <span className="shrink-0 rounded-full bg-amber-500/15 px-2 text-xs font-bold text-amber-600 tabular-nums">{words ? `${n} missing` : n}</span>;
}

function StepGroup({ group: g, title, canWork, onGo }: { group: StepRows; title: string | null; canWork: boolean; onGo: (() => void) | null }) {
  const short = g.rows.filter((r) => r.short > 0).length;
  return (
    <div data-part-list={g.step?.id} className="scroll-mt-32 border-t border-line px-3 py-2 max-sm:scroll-mt-44">
      <div className="mb-1 flex min-h-9 items-center gap-2">
        {onGo ? (
          <button type="button" onClick={onGo} title="Go to this step" className="press group -mx-1 flex min-w-0 items-center gap-2 rounded-md px-1 py-1 text-left hover:bg-raised pointer-coarse:min-h-10">
            <span className={`flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1 text-xs font-bold text-white tabular-nums ${g.ticked ? "bg-emerald-600" : "bg-accent"}`}>{g.n}</span>
            <span translate="no" dir="auto" className="min-w-0 truncate font-semibold">{title}</span>
            <Icon name="arrow" className="h-4 w-4 shrink-0 text-muted opacity-60 group-hover:opacity-100" />
          </button>
        ) : (
          <h4 className="font-semibold text-muted">Not in a step</h4>
        )}
        <span className="flex-1" />
        {g.ticked ? <span className="shrink-0 text-xs font-semibold text-emerald-600">Done</span> : short ? <Short n={short} words /> : <span className="shrink-0 text-xs font-semibold text-emerald-600">Parts ready</span>}
      </div>
      <ul className="gap-x-6 xl:grid xl:grid-cols-2">
        {g.rows.map((n) => (
          <Row key={n.part.id} need={n} canWork={canWork} />
        ))}
      </ul>
    </div>
  );
}

// Its way to the robot in five parts: started, at QA or arrived, here, in the robot.
function Steps5({ stage }: { stage: Stage }) {
  return (
    <span className="flex gap-0.5" aria-hidden>
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} className={`h-1.5 w-3.5 rounded-full ${i <= stage ? COLOR[stage] : "bg-line-strong/60"}`} />
      ))}
    </span>
  );
}

function Row({ need: n, canWork, children }: { need: Need; canWork: boolean; children?: React.ReactNode }) {
  const stage = stageOf(n);
  return (
    <li className="flex items-center gap-2 border-b border-line/60 py-1 last:border-0">
      <div className="min-w-0 flex-1">
        <button type="button" onClick={() => void openPartWindow(n.part.id)} className="press flex w-full min-w-0 items-center gap-2.5 rounded-md px-1 py-1 text-left hover:bg-raised pointer-coarse:min-h-11">
          <Thumb url={n.part.thumbUrl} />
          <span className="min-w-0 flex-1">
            <span translate="no" className="line-clamp-2 text-[0.9375rem] leading-tight font-medium">{n.part.name}</span>
            <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <Steps5 stage={stage} />
              <span className={`font-semibold ${TEXT[stage]}`}>
                {stage === 4 ? <span>In Robot</span> : stage === 3 ? <span>Here</span> : <span className="inline-block first-letter:uppercase">{whereText(n.where)}</span>}
              </span>
              {n.short > 0 && <Due due={n.due} />}
              {n.short > 0 && n.here > 0 && <span className="text-muted">{`${n.here} of ${n.copies} here`}</span>}
              {n.short > 0 && n.part.stock.made > 0 && <span className="text-muted">{`${n.part.stock.made} of ${n.part.qty} made`}</span>}
              {n.part.number && <span className="truncate font-mono text-subtle max-sm:hidden">{n.part.number}</span>}
            </span>
          </span>
          <span className="shrink-0 text-base font-bold tabular-nums">×{n.copies}</span>
        </button>
        {children}
      </div>
      {stage === 3 && <StepRobotButton needs={[n]} canWork={canWork} />}
    </li>
  );
}

// The other way to read it: what is at the CNC, on order, at QA, and which steps wait for each.
function ByWhere({ rows, canWork, nameOf, colorOf, onGo }: { rows: PartRow[]; canWork: boolean; nameOf: (p: Place) => string; colorOf: (p: Place) => string; onGo: (p: Place, stepId: string) => void }) {
  const of = new Map(rows.map((r) => [r.need.part.id, r]));
  const groups: { key: string; name: string; stage: Stage; needs: Need[] }[] = [
    ...byWhere(rows.filter((r) => r.need.short > 0).map((r) => r.need), today())
      .map((g) => ({ key: g.key, name: whereText(g.where), stage: stageOf(g.needs[0]), needs: g.needs }))
      .sort((a, b) => a.stage - b.stage),
    { key: "here", name: "Here", stage: 3, needs: rows.filter((r) => stageOf(r.need) === 3).map((r) => r.need) },
    { key: "robot", name: "In Robot", stage: 4, needs: rows.filter((r) => stageOf(r.need) === 4).map((r) => r.need) },
  ];
  if (!rows.length) return <Nothing missing={false} />;
  return (
    <div className="space-y-5">
      {groups.map(
        (g) =>
          g.needs.length > 0 && (
            <section key={g.key} className="rounded-xl border border-line px-3 py-2">
              <h3 className="mb-1 flex min-h-9 items-center gap-2 text-lg font-semibold">
                <span className={`h-5 w-1.5 shrink-0 rounded-full ${COLOR[g.stage]}`} />
                <span className="block first-letter:uppercase">{g.name}</span>
                <span className="rounded-full bg-raised px-2 text-xs font-bold text-fg-2 tabular-nums">{g.needs.length}</span>
              </h3>
              <ul className="gap-x-6 xl:grid xl:grid-cols-2">
                {g.needs.map((n) => (
                  <Row key={n.part.id} need={n} canWork={canWork}>
                    <span className="flex flex-wrap gap-1 pb-1 pl-12">
                      {of.get(n.part.id)!.at.map(({ step, n: i, place, copies }, k) =>
                        step ? (
                          <button key={k} type="button" onClick={() => onGo({ systemId: step.systemId, sub: step.subCode }, step.id)} className="press inline-flex max-w-full items-center gap-1.5 rounded-md bg-raised px-2 py-0.5 text-xs font-medium hover:bg-line pointer-coarse:min-h-9">
                            <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: colorOf(place) }} />
                            <span translate="no" className="truncate">{nameOf(place)}</span>
                            <span className="shrink-0 tabular-nums">{`Step ${i}`}</span>
                            <span className="shrink-0 text-muted tabular-nums">×{copies}</span>
                          </button>
                        ) : (
                          <span key={k} className="px-1 text-xs text-subtle">Not in a step</span>
                        ),
                      )}
                    </span>
                  </Row>
                ))}
              </ul>
            </section>
          ),
      )}
    </div>
  );
}
