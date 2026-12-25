"use client";

import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { Dialog } from "@/components/Dialog";
import { placeKey } from "@/lib/assembly/groups";
import { byWhere, whereText, type Need, type Readiness, type Target } from "@/lib/assembly/ready";
import type { Book } from "@/lib/assembly/view";
import type { AssemblyStep } from "@/lib/data/assembly";
import { Thumb } from "./PartSearch";
import { Due } from "./ReadyLine";

// The parts a step or a place waits for, by where they are; for a step also what the steps before it
// miss, so "can we start wiring tomorrow" is answered in one window. A tap opens the part.
export function MissingWindow({ book, ready, target, onClose }: { book: Book; ready: Readiness; target: Target; onClose: () => void }) {
  const step = "step" in target ? target.step : null;
  const r = step ? ready.step(step) : null;
  const own = r ? r.short : ready.place((target as { place: Parameters<Readiness["place"]>[0] }).place).short;
  const before = step ? ready.before(step) : [];
  return (
    <Dialog open onClose={onClose} title="What's missing" sheet>
      <div className="space-y-5">
        {r && r.gone > 0 && <p className="text-sm text-amber-600">{`${r.gone} of its parts left CAD: a CAD member checks the step.`}</p>}
        {own.length > 0 ? (
          <Missing title={step ? "For this step" : null} short={own} book={book} at={step} />
        ) : (
          step && !r?.gone && <p className="text-sm text-muted">{r?.needs.length ? "This step's own parts are all here." : "This step needs no parts of its own."}</p>
        )}
        {before.length > 0 && <Missing title="For the steps before it" short={before} book={book} at={step} />}
      </div>
    </Dialog>
  );
}

function Missing({ title, short, book, at }: { title: string | null; short: Need[]; book: Book; at: AssemblyStep | null }) {
  return (
    <section>
      {title && <h3 className="mb-2 font-semibold">{title}</h3>}
      <div className="space-y-3">
        {byWhere(short).map((g) => (
          <div key={g.key}>
            <p className="mb-1 flex items-center gap-2 text-sm font-semibold text-amber-600">
              <span className="block first-letter:uppercase">{whereText(g.where)}</span>
              <span className="rounded-full bg-amber-500/15 px-1.5 text-[0.6875rem] tabular-nums">{g.needs.length}</span>
            </p>
            <ul className="space-y-0.5">
              {g.needs.map((n) => (
                <PartRow key={n.part.id} need={n} book={book} at={at} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

// One missing part: how many of what it takes, its date, what is finished, and who gets the few that are here.
export function PartRow({ need: n, book, at, where = false }: { need: Need; book: Book; at: AssemblyStep | null; where?: boolean }) {
  const kept = n.kept?.step;
  const list = kept ? book.steps({ systemId: kept.systemId, sub: kept.subCode }) : [];
  // Named by its place when the step it's kept for is in another column.
  const away = kept?.systemId && (!at || placeKey({ systemId: kept.systemId, sub: kept.subCode }) !== placeKey({ systemId: at.systemId, sub: at.subCode }));
  return (
    <li>
      <button type="button" onClick={() => void openPartWindow(n.part.id)} className="press flex w-full items-center gap-2.5 rounded-md px-1 py-1 text-left hover:bg-raised pointer-coarse:min-h-11">
        <Thumb url={n.part.thumbUrl} small />
        <span className="min-w-0 flex-1">
          <span translate="no" className="block truncate text-[0.9375rem]">
            {n.part.name}
          </span>
          <span className="flex flex-wrap gap-x-2 text-xs text-subtle">
            {where && <span>{whereText(n.where)}</span>}
            <Due due={n.due} />
            {n.part.stock.made > 0 && <span>{`${n.part.stock.made} of ${n.part.qty} made`}</span>}
            {kept && (
              <span>
                <span>{`${n.kept!.copies} here, kept for step ${list.indexOf(kept) + 1}`}</span>
                {away && (
                  <>
                    {" · "}
                    <span translate="no">{kept.subCode ? book.subName(kept.systemId!, kept.subCode) : book.systemName(kept.systemId!)}</span>
                  </>
                )}
              </span>
            )}
          </span>
        </span>
        <span className="shrink-0 text-xs font-semibold text-fg-2 tabular-nums">{n.short === n.copies ? `×${n.copies}` : `${n.short} of ${n.copies} missing`}</span>
      </button>
    </li>
  );
}
