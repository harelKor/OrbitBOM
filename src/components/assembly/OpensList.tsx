"use client";

import { useState } from "react";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { firstParts, type Opens, type OpensPart } from "@/lib/assembly/opens";
import { whereText } from "@/lib/assembly/ready";
import { Thumb } from "./PartSearch";
import { Due } from "./ReadyLine";

// What opens more steps (Harel, 2026-12-31): what to do tonight, the quickest first, each part a way to its
// window. A part says only its name, amount and where it is. Nothing to say: nothing shown. The rules are in
// lib/assembly/opens.ts.
const MAX_ROWS = 4; // more than this starts folded

export function OpensList({ opens }: { opens: Opens[] }) {
  const [all, setAll] = useState(false);
  if (!opens.length) return null;
  const more = opens.reduce((n, o) => n + o.parts.length, 0) > MAX_ROWS;
  const shown = all ? opens : firstParts(opens, MAX_ROWS);
  return (
    <section className="rounded-lg border border-dashed border-line p-2.5">
      <h2 className="mb-1.5 text-xs text-subtle">What opens more steps</h2>
      <ul className="space-y-2.5">
        {shown.map((o, i) => (
          <li key={o.key}>
            <p className="he-rtl flex flex-wrap items-baseline gap-x-1.5 px-1 text-left text-sm">
              <span className="font-semibold">{todo(o, opens[i].parts.length)}</span>
              {o.due && <Due due={o.due} />}
              <span className="font-semibold text-ok">{o.steps === 1 ? "1 more step can be built" : `${o.steps} more steps can be built`}</span>
            </p>
            <ul className="mt-0.5 grid gap-x-4 sm:grid-cols-2">
              {o.parts.map((p) => (
                <Row key={p.part.id} {...p} />
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {more && (
        <button type="button" className="press mt-1 px-1 text-xs font-semibold text-accent pointer-coarse:min-h-9" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? "Show less" : "Show all"}
        </button>
      )}
    </section>
  );
}

function todo({ how, vendor }: Opens, n: number): string {
  if (how === "qa") return n === 1 ? "Pass QA on this part:" : `Pass QA on these ${n} parts:`;
  if (how === "arrived") return n === 1 ? "Put this part away:" : `Put these ${n} parts away:`;
  if (how === "order") return vendor ? `When the ${vendor} order arrives:` : "When this order arrives:";
  return n === 1 ? "When this part is here:" : `When these ${n} parts are here:`;
}

function Row({ part, copies }: OpensPart) {
  return (
    <li>
      <button type="button" onClick={() => void openPartWindow(part.id)} className="press flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-md px-1 py-1 text-left hover:bg-raised">
        <Thumb url={part.thumbUrl} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span translate="no" dir="auto" className="truncate text-sm font-medium">{part.name}</span>
          <span className="truncate text-xs text-muted first-letter:uppercase">{whereText(part.stock.where)}</span>
        </span>
        <span className="shrink-0 text-sm font-bold tabular-nums">×{copies}</span>
      </button>
    </li>
  );
}
