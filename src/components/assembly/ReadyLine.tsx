"use client";

import { LocalTime } from "@/components/ui/LocalTime";
import type { Place } from "@/lib/assembly/groups";
import { placeKey } from "@/lib/assembly/groups";
import { byWhere, whereText, type Group, type NowStep, type Readiness } from "@/lib/assembly/ready";
import type { Book } from "@/lib/assembly/view";
import type { AssemblyStep } from "@/lib/data/assembly";

// What's missing to start (plan/missing-to-start.md, Harel 2026-12-24): one line under a step's
// title, and the summary on top of a column. The rules are in lib/assembly/ready.ts.

const parts = (n: number) => `${n} part${n === 1 ? "" : "s"}`;

export const today = () => new Date().toLocaleDateString("en-CA"); // yyyy-mm-dd, the viewer's own day

// When an order comes: "(12 Feb)", or "(was due 12 Feb)" once that day has passed.
export function Due({ due }: { due: string | null }) {
  if (!due) return null;
  const late = due < today();
  return late ? (
    <span className="font-semibold text-rose-600">
      (<span>was due</span> <LocalTime at={due} style="day" />)
    </span>
  ) : (
    <span>
      (<LocalTime at={due} style="day" />)
    </span>
  );
}

function Groups({ groups }: { groups: Group[] }) {
  return groups.map((g, i) => (
    <span key={g.key}>
      {i > 0 && ", "}
      <span>{`${g.needs.length} ${whereText(g.where)}`}</span>
      {g.due && " "}
      <Due due={g.due} />
    </span>
  ));
}

export function ReadyLine({ step, list, ready, done, onMissing }: { step: AssemblyStep; list: AssemblyStep[]; ready: Readiness; done: boolean; onMissing: () => void }) {
  if (!ready.known) return null;
  const r = ready.step(step);
  if (done) return r.remade ? <p className="text-xs font-semibold text-amber-600">{r.remade === 1 ? "1 part is being remade" : `${r.remade} parts are being remade`}</p> : null;
  if (r.state === "done") return null; // ticked off a moment ago, the page not drawn again yet
  const n = r.inside?.now ?? 0;
  const inside = n > 0 && <span>{n === 1 ? "1 step can be built now" : `${n} steps can be built now`}</span>;
  if (r.state === "now")
    return <p className="text-xs font-semibold text-emerald-600">{inside || (r.needs.length ? "Parts ready" : "Ready to start")}</p>;
  // Whatever holds it opens the window: its own missing parts, then those of the steps before it.
  return (
    <button type="button" onClick={onMissing} className={`press -mx-1 rounded px-1 text-left text-xs font-semibold hover:bg-raised pointer-coarse:min-h-9 ${r.state === "after" ? "text-muted" : "text-amber-600"}`}>
      {r.state === "after" ? (
        <span>{`${r.needs.length ? "Parts ready, after step" : "After step"} ${list.indexOf(r.after!) + 1}`}</span>
      ) : (
        <>
          {inside}
          {inside && r.short.length > 0 && " · "}
          {r.short.length > 0 && <span>{`Waiting on ${parts(r.short.length)}`}</span>}
          {r.short.length > 0 && !inside && (
            <>
              {": "}
              <Groups groups={byWhere(r.short, today())} />
            </>
          )}
          {r.gone > 0 && (inside || r.short.length > 0) && " · "}
          {r.gone > 0 && <span>{`${r.gone} of its parts left CAD`}</span>}
        </>
      )}{" "}
      ›
    </button>
  );
}

const CHIP = "press inline-flex min-w-8 items-center justify-center gap-1 rounded-md border px-2 py-0.5 text-sm font-semibold tabular-nums active:scale-[0.98] pointer-coarse:min-h-9";
// On the whole robot dozens of steps can be ready at once: the first ones in build order do.
const MAX_CHIPS = 12;

export function ReadySummary({
  book,
  place,
  ready,
  onGo,
  onMissing,
}: {
  book: Book;
  place: Place;
  ready: Readiness;
  onGo: (p: Place, stepId: string) => void;
  onMissing: () => void;
}) {
  if (!ready.known) return null;
  const list = book.steps(place);
  const r = ready.place(place);
  if (!r.now.length && !r.after.length && !r.waiting.length && !r.short.length) return null;
  // A step of a place under this one is named by it.
  const nameOf = (x: NowStep) => {
    if (placeKey(x.place) === placeKey(place) || !x.place.systemId) return null;
    const sub = x.place.sub ? book.subName(x.place.systemId, x.place.sub) : null;
    if (place.systemId) return sub;
    const sys = book.systemName(x.place.systemId);
    return sub ? `${sys} › ${sub}` : sys;
  };
  // The steps of one place together, under its name once.
  const shown = new Map<string, NowStep[]>();
  for (const x of r.now.slice(0, MAX_CHIPS)) shown.set(placeKey(x.place), [...(shown.get(placeKey(x.place)) ?? []), x]);
  const chips = (steps: AssemblyStep[]) =>
    steps.map((s) => (
      <button key={s.id} className={`${CHIP} border-line text-fg-2 hover:bg-raised`} onClick={() => onGo(place, s.id)} aria-label={`Step ${list.indexOf(s) + 1}`}>
        {list.indexOf(s) + 1}
      </button>
    ));
  return (
    <section className="space-y-2 rounded-lg border border-line bg-surface px-3 py-2.5 text-sm">
      {r.now.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-emerald-600">Build now</span>
          {[...shown].map(([k, steps]) => {
            const name = nameOf(steps[0]);
            return (
              <span key={k} className="flex max-w-full flex-wrap items-center gap-1.5">
                {name && (
                  <span translate="no" className="ml-1 min-w-0 truncate text-fg-2">
                    {name}
                  </span>
                )}
                {steps.map((x) => (
                  <button key={x.step.id} className={`${CHIP} border-emerald-500/40 bg-emerald-500/10 text-emerald-600`} onClick={() => onGo(x.place, x.step.id)} aria-label={`Step ${x.n}`}>
                    {x.n}
                  </button>
                ))}
              </span>
            );
          })}
          {r.now.length > MAX_CHIPS && <span className="text-xs text-subtle">{`and ${r.now.length - MAX_CHIPS} more`}</span>}
        </div>
      )}
      {r.after.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted">Parts are here, but earlier steps come first</span>
          {chips(r.after)}
        </div>
      )}
      {(r.waiting.length > 0 || r.short.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-amber-600">Waiting for parts</span>
          {chips(r.waiting)}
          {r.short.length > 0 && (
            <button className="press rounded px-1.5 font-semibold text-amber-600 underline underline-offset-2 hover:bg-raised pointer-coarse:min-h-9" onClick={onMissing}>
              {`${parts(r.short.length)} missing`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
