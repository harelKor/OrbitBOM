"use client";

import { Dialog } from "@/components/Dialog";
import { Badge } from "@/components/ui/Badge";
import { Icon } from "@/components/ui/Icon";
import { LocalTime } from "@/components/ui/LocalTime";
import { buildTotal, hoursText, type BuildView } from "@/lib/print/build";

// A 3D Printing pack's build made by Claude (plan/print-builds.md, Harel 2027-01-01): what each plate takes, what
// was set for each part and why, and the file: a project for Bambu Studio, or the Markforged's plates for Eiger. No approval on it (Harel).

export const buildLine = (b: BuildView) => {
  const t = buildTotal(b.plates);
  return t ? `${hoursText(t.seconds)} · ${Math.round(t.grams)} g` : null;
};

export function BuildWindow({ build, name, onClose }: { build: BuildView; name: string; onClose: () => void }) {
  const nameOf = new Map(build.parts.map((p) => [p.id, p.name]));
  const line = buildLine(build);
  const eiger = build.file === "zip";
  return (
    <Dialog
      open
      onClose={onClose}
      width="w-[min(40rem,calc(100vw-2rem))]"
      sheet
      title={
        <span>
          <span>{"Claude's build"}</span> · <span translate="no">{name}</span>
        </span>
      }
      actions={
        <a className="btn-primary min-h-9 gap-1.5 active:scale-[0.98]" href={`/api/print-builds/${build.id}`} title={eiger ? "An STL for each plate" : "Opens in Bambu Studio"}>
          <Icon name="download" />
          <span>{eiger ? "Plates for Eiger" : "Bambu Studio file"}</span>
        </a>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        {build.old.length > 0 && (
          <div className="flex flex-col gap-1 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2">
            <span className="font-semibold text-warn">Out of date</span>
            <ul className="flex flex-col gap-0.5">
              {build.old.map((r) => (
                <li key={`${r.part}${r.text}`} className="flex flex-wrap gap-x-1.5">
                  {r.part && <span translate="no" dir="auto" className="font-semibold">{r.part}</span>}
                  <span>{r.text}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted tabular-nums">
          <span translate="no" className="font-semibold text-fg">{build.printer}</span>
          {(line || !eiger) && <span>{line ?? "Not sliced: no time yet"}</span>}
          <span>
            <LocalTime at={build.at} />
            {build.by && <span translate="no"> · {build.by}</span>}
          </span>
        </div>
        {build.note && <p translate="no" dir="auto" className="whitespace-pre-wrap">{build.note}</p>}
        <p className="text-muted">{eiger ? "Load each plate into Eiger and set what its parts say below." : "Look at the warnings in Bambu Studio before printing."}</p>
        <section className="flex flex-col gap-1">
          <h3 className="font-semibold">Print plates</h3>
          <ul className="divide-y divide-line">
            {build.plates.map((p, i) => (
              <li key={i} className="flex flex-col gap-0.5 py-2">
                <span className="flex flex-wrap items-baseline justify-between gap-x-3 tabular-nums">
                  <span className="font-semibold">
                    <span>{`Plate ${i + 1}`}</span>
                    <span translate="no" className="font-normal text-muted"> · {p.material}</span>
                  </span>
                  {p.seconds !== null && p.grams !== null && <span>{`${hoursText(p.seconds)} · ${Math.round(p.grams)} g`}</span>}
                </span>
                <span translate="no" dir="auto" className="text-xs text-muted">{p.parts.map((c) => `${nameOf.get(c.id) ?? "?"} ×${c.n}`).join(", ")}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="flex flex-col gap-1">
          <h3 className="font-semibold">Parts</h3>
          <ul className="divide-y divide-line">
            {build.parts.map((p) => (
              <li key={p.id} className="flex flex-col gap-0.5 py-2">
                <span className="flex min-w-0 items-baseline gap-2">
                  <span translate="no" dir="auto" className="min-w-0 font-semibold break-words">{p.name}</span>
                  {p.out ? <Badge tone="warn">Not in it</Badge> : <span className="shrink-0 text-muted tabular-nums">×{p.quantity}</span>}
                </span>
                {p.out ? (
                  <span translate="no" className="text-warn">{p.out}</span>
                ) : (
                  <>
                    {p.why && <span translate="no" dir="auto">{p.why}</span>}
                    {p.special && <span translate="no" className="text-xs text-muted">{p.special}</span>}
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Dialog>
  );
}
