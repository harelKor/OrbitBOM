"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { useLang } from "@/components/shell/Hebrew";
import { Icon } from "@/components/ui/Icon";
import { Segmented } from "@/components/ui/Segmented";
import { placeKey, subColor, systemColor, type Place } from "@/lib/assembly/groups";
import { passes, partRows, sectionKey, sectionsOf, stageOf, type Filter, type PartRow, type Section, type StepRows } from "@/lib/assembly/partsList";
import { byWhere, whereText, type Need, type Readiness } from "@/lib/assembly/ready";
import { stepTitle, type Book } from "@/lib/assembly/view";
import type { AssemblyStep } from "@/lib/data/assembly";
import { PartPeek, PartStatus, STAGE_COLOR } from "./PartPeek";
import { Thumb } from "./PartSearch";
import { today } from "./ReadyLine";

// Every part under the step that takes it: what's here, what's missing and how far along it is (Harel,
// 2026-12-26: "see easily which parts are missing for where, and what stage they are on and access them
// directly"). Little at once (Harel, the same day): the sub-assemblies closed with how many each still
// misses, then a part's name, amount and where it is; the rest is in its small window (PartPeek).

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
  const list = useRef<HTMLDivElement>(null);
  const words = query.trim().toLowerCase().split(/\s+/);
  const found = (n: Need) => words.every((w) => `${n.part.name} ${n.part.number ?? ""}`.toLowerCase().includes(w));
  const every = useMemo(() => partRows(sections), [sections]);
  const missing = every.filter((r) => r.need.short > 0).length;
  const nameOf = (p: Place) => (p.sub && p.systemId ? book.subName(p.systemId, p.sub) : p.systemId ? book.systemName(p.systemId) : title);
  const colorOf = (p: Place) => (p.sub ? subColor(p.sub) : p.systemId && !place.systemId ? systemColor(book.systems.findIndex((s) => s.id === p.systemId)) : "var(--color-accent)");
  const shown = sections.flatMap((s) => {
    const steps = s.steps.flatMap((x) => {
      const rows = x.rows.filter((n) => passes(n, filter) && found(n));
      return rows.length ? [{ ...x, rows }] : [];
    });
    return steps.length ? [{ ...s, steps }] : [];
  });
  // Opened from a step, or in a sub-assembly: at its place in the list.
  const { step } = target;
  const first = step ? step.id : place.sub ? placeKey(place) : null;
  const firstIn = step ? sectionKey(book, step) : null;
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set([firstIn ?? first ?? ""]));
  const isOpen = (key: string, of: number) => of === 1 || !!query.trim() || opened.has(key);
  const [peek, setPeek] = useState<{ part: string; group?: StepRows } | null>(null);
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
    setOpened((f) => {
      const next = new Set(f);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const missingIn = (s: Section) => s.steps.reduce((n, x) => n + x.rows.filter((r) => r.short > 0).length, 0);
  const groups = view === "where" ? whereGroups(every.filter((r) => passes(r.need, filter) && found(r.need))) : [];
  const row = peek && every.find((r) => r.need.part.id === peek.part);
  // Pressed under a step: that step's own copies. The page's data may be newer than the press.
  const inStep = peek?.group && sections.flatMap((s) => s.steps).find((g) => g.step?.id === peek.group!.step?.id)?.rows.find((n) => n.part.id === peek.part);
  const need = row && (inStep || row.need);

  return (
    <Dialog
      open
      onClose={onClose}
      sheet
      width="w-[min(46rem,calc(100vw-2rem))]"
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
        <div className="z-[1] -mx-5 sm:sticky sm:top-14 mb-4 flex flex-wrap items-center gap-2 border-b border-line bg-surface px-5 pb-3 max-sm:-mx-4 max-sm:px-4">
          <Segmented label="Show parts" value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "missing", label: `${missing} missing` }]} />
          <Segmented label="Group by" value={view} onChange={setView} options={[{ value: "steps", label: "By step" }, { value: "where", label: "By where it is" }]} />
          <input type="search" className="input h-10 min-w-40 flex-1" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search parts" />
        </div>
        <div className="space-y-3">
          {view === "where"
            ? groups.map((g) => (
                <Fold key={g.key} id={g.key} open={isOpen(g.key, groups.length)} onFold={() => fold(g.key)} color={<span className={`h-5 w-1.5 shrink-0 rounded-full ${STAGE_COLOR[g.stage]}`} />} name={<span className="block truncate first-letter:uppercase">{g.name}</span>} end={<span className="text-sm font-semibold text-muted tabular-nums">{g.needs.length}</span>}>
                  <ul className="divide-y divide-line">
                    {g.needs.map((n) => (
                      <Row key={n.part.id} need={n} plain onPress={() => setPeek({ part: n.part.id })} />
                    ))}
                  </ul>
                </Fold>
              ))
            : shown.map((s) => {
                const key = placeKey(s.place);
                const short = missingIn(s);
                return (
                  <Fold
                    key={key}
                    id={key}
                    open={isOpen(key, shown.length)}
                    onFold={() => fold(key)}
                    color={<span className="h-5 w-1.5 shrink-0 rounded-full" style={{ background: colorOf(s.place) }} />}
                    name={<span translate="no">{nameOf(s.place)}</span>}
                    end={short ? <span className="text-sm font-semibold text-amber-600 tabular-nums">{`${short} missing`}</span> : <AllHere />}
                  >
                    {s.steps.map((x, i) => (
                      <StepGroup key={x.step?.id ?? i} group={x} title={x.step ? stepTitle(book, x.step, lang) : null} onPress={(part) => setPeek({ part, group: x })} onGo={x.step ? () => visit({ systemId: x.step!.systemId, sub: x.step!.subCode }, x.step!.id) : null} />
                    ))}
                  </Fold>
                );
              })}
          {!(view === "where" ? groups : shown).length && <Nothing missing={filter === "missing" && !query} />}
        </div>
      </div>
      {row && need && (
        <PartPeek part={need.part} qty={need.copies} need={need} canWork={canWork} onClose={() => setPeek(null)}>
          <ul className="space-y-1">
            {row.at.map(({ step: x, n, place: p, copies }, k) =>
              x ? (
                <li key={k}>
                  <button type="button" onClick={() => visit({ systemId: x.systemId, sub: x.subCode }, x.id)} title="Go to this step" className="press flex min-h-9 w-full items-center gap-2 rounded-md px-1 text-left text-sm font-medium hover:bg-raised">
                    <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: colorOf(p) }} />
                    <span translate="no" className="min-w-0 truncate">{nameOf(p)}</span>
                    <span className="shrink-0 tabular-nums">{`Step ${n}`}</span>
                    <span className="shrink-0 text-muted tabular-nums">×{copies}</span>
                    <span className="flex-1" />
                    <Icon name="arrow" className="h-4 w-4 shrink-0 text-muted" />
                  </button>
                </li>
              ) : (
                <li key={k} className="px-1 text-sm text-muted">Not in a step</li>
              ),
            )}
          </ul>
        </PartPeek>
      )}
    </Dialog>
  );
}

const AllHere = () => (
  <span className="text-emerald-600" title="Every part is here.">
    <Icon name="check" className="h-5 w-5" />
  </span>
);

function Fold({ id, open, onFold, color, name, end, children }: { id: string; open: boolean; onFold: () => void; color: React.ReactNode; name: React.ReactNode; end: React.ReactNode; children: React.ReactNode }) {
  return (
    <section data-part-list={id} className="scroll-mt-32 overflow-hidden rounded-xl border-2 border-line-strong max-sm:scroll-mt-16">
      <button type="button" onClick={onFold} aria-expanded={open} className="press flex min-h-12 w-full items-center gap-2.5 bg-raised/60 px-3 py-2 text-left hover:bg-raised">
        {color}
        <h3 className="min-w-0 flex-1 truncate text-lg font-semibold">{name}</h3>
        {end}
        <Icon name="chevron" className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? "rotate-90" : ""}`} />
      </button>
      {open && <div className="space-y-2 border-t-2 border-line-strong p-2">{children}</div>}
    </section>
  );
}

const Nothing = ({ missing }: { missing: boolean }) => <p className={`rounded-xl border border-dashed border-line p-8 text-center ${missing ? "font-semibold text-emerald-600" : "text-muted"}`}>{missing ? "Every part is here." : "No parts match."}</p>;

function StepGroup({ group: g, title, onPress, onGo }: { group: StepRows; title: string | null; onPress: (partId: string) => void; onGo: (() => void) | null }) {
  return (
    <div data-part-list={g.step?.id} className="scroll-mt-32 overflow-hidden rounded-lg border border-line-strong max-sm:scroll-mt-16">
      <div className="flex min-h-10 items-center gap-2 border-b border-line-strong bg-raised/50 px-2.5">
        {onGo ? (
          <button type="button" onClick={onGo} title="Go to this step" className="press group flex min-w-0 flex-1 items-center gap-2 text-left text-sm pointer-coarse:min-h-10">
            <span className={`flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1 text-xs font-bold text-white tabular-nums ${g.ticked ? "bg-emerald-600" : "bg-accent"}`}>{g.n}</span>
            <span translate="no" dir="auto" className="min-w-0 truncate font-semibold text-fg-2 group-hover:text-fg">{title}</span>
            <Icon name="arrow" className="h-4 w-4 shrink-0 text-muted opacity-60 group-hover:opacity-100" />
          </button>
        ) : (
          <h4 className="flex-1 text-sm font-semibold text-muted">Not in a step</h4>
        )}
        {(g.ticked || !g.rows.some((r) => r.short > 0)) && <AllHere />}
      </div>
      <ul className="divide-y divide-line px-1.5 py-0.5">
        {g.rows.map((n) => (
          <Row key={n.part.id} need={n} onPress={() => onPress(n.part.id)} />
        ))}
      </ul>
    </div>
  );
}

// `plain`: under a heading that already says where it is.
function Row({ need: n, plain = false, onPress }: { need: Need; plain?: boolean; onPress: () => void }) {
  return (
    <li>
      <button type="button" onClick={onPress} className="press flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-md px-1 py-1 text-left hover:bg-raised">
        <Thumb url={n.part.thumbUrl} />
        <span className="flex min-w-0 flex-1 items-center gap-x-3 max-sm:flex-col max-sm:items-start">
          <span translate="no" className="line-clamp-2 min-w-0 flex-1 text-[0.9375rem] leading-tight font-medium">{n.part.name}</span>
          {!plain && <PartStatus need={n} className="shrink-0 max-sm:text-xs" />}
        </span>
        <span className="w-9 shrink-0 text-right text-base font-bold tabular-nums">×{n.copies}</span>
      </button>
    </li>
  );
}

// The other way to read it: what is at the CNC, on order, at QA.
function whereGroups(rows: PartRow[]) {
  const needs = rows.map((r) => r.need);
  return [
    ...byWhere(needs.filter((n) => n.short > 0), today())
      .map((g) => ({ key: g.key, name: whereText(g.where), stage: stageOf(g.needs[0]), needs: g.needs }))
      .sort((a, b) => a.stage - b.stage),
    { key: "here", name: "Here", stage: 3 as const, needs: needs.filter((n) => stageOf(n) === 3) },
    { key: "robot", name: "In Robot", stage: 4 as const, needs: needs.filter((n) => stageOf(n) === 4) },
  ].filter((g) => g.needs.length > 0);
}
