"use client";

import { useState } from "react";
import { useLang } from "@/components/shell/Hebrew";
import { LocalTime } from "@/components/ui/LocalTime";
import { placeKey, subColor, systemColor, type Place } from "@/lib/assembly/groups";
import { say } from "@/lib/assembly/guide";
import { byWhere, whereText, type Group, type Readiness } from "@/lib/assembly/ready";
import { standsFor, stepTitle, type Book } from "@/lib/assembly/view";
import type { NextRow } from "@/lib/assembly/working";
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
    <span className="font-semibold text-bad">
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

export function ReadyLine({ step, list, ready, done, onMissing, onMore }: { step: AssemblyStep; list: AssemblyStep[]; ready: Readiness; done: boolean; onMissing: () => void; onMore?: () => void }) {
  const lang = useLang();
  if (!ready.known) return null;
  const r = ready.step(step);
  if (done)
    return (
      <>
        {r.remade > 0 && <p className="text-xs font-semibold text-warn">{r.remade === 1 ? "1 part is being remade" : `${r.remade} parts are being remade`}</p>}
        {/* CAD asked for more after the step was built: the tick stays (Harel, 2026-12-29). */}
        {r.more && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-warn">
            <span>{`${r.more.copies} more since it was built`}</span>
            {!r.more.here && <span className="font-normal text-muted">Not here yet</span>}
            {r.more.here && onMore && (
              <button type="button" onClick={onMore} className="press rounded-md border border-amber-500/60 px-2 py-0.5 hover:bg-amber-500/10 active:scale-[0.98] pointer-coarse:min-h-9">
                They&apos;re in
              </button>
            )}
          </p>
        )}
      </>
    );
  if (r.state === "done") return null; // ticked off a moment ago, the page not drawn again yet
  const n = r.inside?.now ?? 0;
  const inside = n > 0 && <span>{n === 1 ? "1 step can be built now" : `${n} steps can be built now`}</span>;
  if (r.state === "now")
    return <p className="text-xs font-semibold text-ok">{inside || (r.needs.length ? "Parts ready" : "Ready to start")}</p>;
  // Whatever holds it opens the window: its own missing parts, then those of the steps before it.
  return (
    // Several pieces of text: in Hebrew they follow each other from the right ("auto" can't tell, as each is isolated).
    <button type="button" dir={lang === "he" ? "rtl" : undefined} onClick={onMissing} className={`press -mx-1 rounded px-1 text-left text-xs font-semibold hover:bg-raised pointer-coarse:min-h-9 ${r.state === "after" ? "text-muted" : "text-warn"}`}>
      {r.state === "after" ? (
        // In another job: its name, as on the build map (that step isn't on a job's own page).
        r.after!.job && r.after!.job.en !== step.job?.en ? (
          <span>
            <span>{r.needs.length ? "Parts ready, after" : "After"}</span> <span translate="no" dir="auto">{say(r.after!.job, lang)}</span>
          </span>
        ) : (
          <span>{`${r.needs.length ? "Parts ready, after step" : "After step"} ${list.indexOf(r.after!) + 1}`}</span>
        )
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
// On the whole robot many places can go on at once: the first ones in build order, the rest on a tap.
const MAX_NEXT = 8;

// What can be built now, one row a system or sub-assembly, as different students build them side by
// side (Harel, 2026-12-26: "next steps so students can see what is available to build"). The ones somebody is
// on come last, with their name (`rows`, lib/assembly/working.ts). `children`: Fetch, under them.
export function NextSteps({ book, place, rows, me, onGo, free, children }: { book: Book; place: Place; rows: NextRow[]; me?: string; onGo: (p: Place, stepId: string) => void; free?: React.ReactNode; children?: React.ReactNode }) {
  const lang = useLang();
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const nameOf = (p: Place) => {
    if (placeKey(p) === placeKey(place) || !p.systemId) return null;
    const sub = p.sub ? book.subName(p.systemId, p.sub) : null;
    if (place.systemId) return sub;
    return sub ? `${book.systemName(p.systemId)} › ${sub}` : book.systemName(p.systemId);
  };
  const colorOf = (p: Place) => (p.sub ? subColor(p.sub) : p.systemId ? systemColor(book.systems.findIndex((s) => s.id === p.systemId)) : null);
  return (
    <section className="rounded-lg border border-dashed border-line p-2.5">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h2 className="text-xs text-subtle">Next steps</h2>
        {free}
      </div>
      <ul className="flex flex-wrap gap-1.5">
        {rows.slice(0, all ? undefined : MAX_NEXT).map((x) => {
          const name = nameOf(x.place);
          const mine = !!x.worker && x.worker.id === me;
          const color = colorOf(standsFor(x.step) ?? x.place);
          return (
            <li key={x.step.id} className="max-w-full">
              <button type="button" onClick={() => onGo(x.place, x.step.id)} className={`press flex max-w-full items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-sm text-fg-2 hover:bg-raised hover:text-fg pointer-coarse:min-h-10 ${x.worker ? (mine ? "border-accent" : "border-line opacity-60") : "border-line"}`}>
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm bg-emerald-500" style={color ? { background: color } : undefined} />
                {name && <span translate="no" className="shrink-0 font-semibold text-fg">{name}</span>}
                <span className="shrink-0 tabular-nums">{x.n}.</span>
                <span translate="no" dir="auto" className="min-w-0 truncate">{stepTitle(book, x.step, lang)}</span>
                {x.worker && (
                  <span className="shrink-0 font-semibold text-accent">
                    {"· "}
                    {mine ? <span>You</span> : <span translate="no">{x.worker.by}</span>}
                  </span>
                )}
                {x.next > 0 && <span className="shrink-0 text-xs text-subtle">{`and ${x.next} more`}</span>}
                {!!x.more && <span className="shrink-0 text-xs font-semibold text-warn">{`${x.more} more to put in`}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {rows.length > MAX_NEXT && !all && (
        <button type="button" className="press mt-1 text-xs font-semibold text-accent pointer-coarse:min-h-9" onClick={() => setAll(true)}>
          Show all
        </button>
      )}
      {children && <div className="mt-2.5 flex flex-wrap gap-2 empty:hidden">{children}</div>}
    </section>
  );
}

// What the rest of a column waits for; what can be built is in Next steps.

export function ReadySummary({
  book,
  place,
  ready,
  onStep,
  onMissing,
}: {
  book: Book;
  place: Place;
  ready: Readiness;
  onStep: (id: string) => void;
  onMissing: () => void;
}) {
  if (!ready.known) return null;
  const list = book.steps(place);
  const r = ready.place(place);
  if (!r.after.length && !r.waiting.length && !r.short.length) return null;
  const chips = (steps: AssemblyStep[]) =>
    steps.map((s) => (
      <button key={s.id} className={`${CHIP} border-line text-fg-2 hover:bg-raised`} onClick={() => onStep(s.id)} aria-label={`Step ${list.indexOf(s) + 1}`}>
        {list.indexOf(s) + 1}
      </button>
    ));
  return (
    <section className="space-y-2 rounded-lg border border-line bg-surface px-3 py-2.5 text-sm">
      {r.after.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted">Parts are here, but earlier steps come first</span>
          {chips(r.after)}
        </div>
      )}
      {(r.waiting.length > 0 || r.short.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-warn">Waiting for parts</span>
          {chips(r.waiting)}
          {r.short.length > 0 && (
            <button className="press rounded px-1.5 font-semibold text-warn underline underline-offset-2 hover:bg-raised pointer-coarse:min-h-9" onClick={onMissing}>
              {`${parts(r.short.length)} missing`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
