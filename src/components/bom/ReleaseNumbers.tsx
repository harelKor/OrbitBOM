"use client";

import { useState } from "react";
import { LocalTime } from "@/components/ui/LocalTime";
import type { ReleaseNumbers } from "@/lib/data/integration";
import { isLate } from "@/lib/reviews/integration";

// What the app knows about a release line, beside its tick (Harel, 2026-12-29): the most expensive
// ticks were made from memory. It only tells; nothing here stops a release.

// The system's comments that aren't done, over its lines; a tap reads them here.
export function ReleaseComments({ systemId, now }: { systemId: string; now: ReleaseNumbers }) {
  const [open, setOpen] = useState(false);
  const toCheck = now.comments.filter((c) => c.state === "to_check").length;
  const left = now.comments.length - toCheck;
  if (!now.comments.length) return <p className="text-sm text-emerald-600 dark:text-emerald-400">No open comments on this system.</p>;
  return (
    <div className="rounded-md border border-amber-500/40 bg-amber-500/8">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="press flex min-h-9 w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm font-semibold text-amber-700 dark:text-amber-300">
        <span className="he-rtl min-w-0 flex-1 text-left tabular-nums">
          {left > 0 && <span>{left === 1 ? "1 open comment on this system" : `${left} open comments on this system`}</span>}
          {left > 0 && toCheck > 0 && " · "}
          {toCheck > 0 && <span className={left ? "font-normal" : ""}>{toCheck === 1 ? "1 comment to check" : `${toCheck} comments to check`}</span>}
        </span>
        <span aria-hidden className={`text-xs transition-transform ${open ? "rotate-90" : ""}`}>▶</span>
      </button>
      {open && (
        <>
          <ul className="max-h-64 divide-y divide-line overflow-y-auto border-t border-amber-500/30">
            {now.comments.map((c) => (
              <li key={c.id} className="px-2.5 py-2 text-sm">
                <p className="text-xs text-subtle">
                  {c.author && <span translate="no" className="font-semibold text-fg-2">{c.author}</span>} <LocalTime at={c.at} style="ago" />
                  {c.partName && (
                    <>
                      {" · "}
                      <span translate="no">{c.partName}</span>
                    </>
                  )}
                  {c.state === "to_check" && <span className="font-semibold text-sky-600 dark:text-sky-400"> · To check</span>}
                </p>
                <p translate="no" dir="auto" className="whitespace-pre-wrap break-words">{c.body}</p>
              </li>
            ))}
          </ul>
          <a href={`/robots/${now.robotId}/cad-review?system=${systemId}`} target="_blank" rel="noreferrer" className="press flex min-h-9 items-center border-t border-amber-500/30 px-2.5 text-sm font-semibold text-accent-hover hover:underline">
            Open them in 3D
          </a>
        </>
      )}
    </div>
  );
}

const warn = "text-amber-600 dark:text-amber-400";
const over = "font-semibold text-red-600 dark:text-red-400";

// The line's own numbers, under its words. Lines the app knows nothing about have none.
export function ReleaseFact({ line, now }: { line: string; now: ReleaseNumbers }) {
  const text = line === "weights" ? <Weights n={now.noMaterial} /> : line === "limits" ? <Limits robot={now.robot} /> : line === "integration" ? <Integration robot={now.robot} /> : null;
  return text && <p className="he-rtl -mt-0.5 mb-1 basis-full pl-7 text-left text-xs text-subtle tabular-nums">{text}</p>;
}

const Weights = ({ n }: { n: number }) => (n ? <span className={warn}>{n === 1 ? "1 part has no material" : `${n} parts have no material`}</span> : <span>Every part has a material</span>);

function Limits({ robot }: { robot: ReleaseNumbers["robot"] }) {
  if (!robot) return null;
  const { check, totalKg, limits, over: past } = robot;
  if (!check) return <span className={warn}>No Design check yet</span>;
  const size = check.size;
  return (
    <>
      {totalKg != null && (
        <span className={past.weight ? over : "text-fg-2"}>
          <bdi dir="ltr" className="whitespace-nowrap">{limits.weightKg ? `${totalKg.toFixed(1)} / ${limits.weightKg}` : totalKg.toFixed(1)}</bdi> <span>kg</span>
        </span>
      )}
      {size && (
        <>
          {" · "}
          <span className={past.size ? over : "text-fg-2"} title="Length × width × height">
            <bdi dir="ltr" className="whitespace-nowrap">{`${Math.round(size.lengthMm)} × ${Math.round(size.widthMm)} × ${Math.round(size.heightMm)}`}</bdi> <span>mm</span>
          </span>
          {limits.perimeterMm ? (
            <>
              {" · "}
              <span className={size.perimeterMm > limits.perimeterMm ? over : "text-fg-2"}>
                <span>Perimeter</span> <bdi dir="ltr" className="whitespace-nowrap">{`${Math.round(size.perimeterMm)} / ${Math.round(limits.perimeterMm)}`}</bdi> <span>mm</span>
              </span>
            </>
          ) : null}
        </>
      )}
      {" · "}
      <span className={check.moved ? warn : ""}>
        <span>Design check</span> <LocalTime at={check.at} style="ago" />
        {check.moved && <span>, the 3D model changed since</span>}
      </span>
    </>
  );
}

function Integration({ robot }: { robot: ReleaseNumbers["robot"] }) {
  if (!robot) return null;
  if (!robot.last) return <span className={warn}>No integration saved yet</span>;
  const changed = !!robot.updated && !isLate(robot.updated, robot.last);
  return (
    <>
      <span>Last integration:</span> <bdi dir="ltr" translate="no">{robot.last.name}</bdi> (<LocalTime at={robot.last.at} style="ago" />){changed && <span className={warn}> · <span>this system changed since</span></span>}
    </>
  );
}
