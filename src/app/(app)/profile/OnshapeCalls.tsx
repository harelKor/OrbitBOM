"use client";

import { useState } from "react";
import type { MonthSplit } from "@/lib/onshape/usageSplit";

type Answer = MonthSplit & { month: string };

const fmt = (n: number) => n.toLocaleString("en-US");

// This month's Onshape calls by flow and by member (Harel, 2026-12-31), read from
// /api/onshape/usage only when opened, so the page itself does no more work.
export function OnshapeCalls({ everyone }: { everyone: boolean }) {
  const [data, setData] = useState<Answer | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => {
    if (data) return;
    setFailed(false);
    fetch("/api/onshape/usage")
      .then((r) => (r.ok ? (r.json() as Promise<Answer>) : Promise.reject(new Error(String(r.status)))))
      .then(setData, () => setFailed(true));
  };
  const you = data?.members.find((m) => m.you);
  return (
    <details className="text-sm" onToggle={(e) => (e.currentTarget.open ? load() : undefined)}>
      <summary className="flex min-h-9 cursor-pointer items-center text-fg-2 select-none">Where this month&rsquo;s calls went</summary>
      {failed && <p className="mt-1 text-xs text-muted">Couldn&rsquo;t load them. Close and open again to retry.</p>}
      {!data && !failed && <p className="mt-1 text-xs text-muted">Loading…</p>}
      {data && (
        <div className="mt-2 grid gap-4 min-[520px]:grid-cols-2">
          <div>
            <p className="text-xs font-semibold text-muted">
              By flow · team: <span className="font-mono tabular-nums">{fmt(data.total)}</span>
            </p>
            <ul className="mt-1 space-y-0.5">
              {data.flows.map((f) => (
                <Line key={f.label} name={f.label} calls={f.calls} />
              ))}
              {data.unsplit > 0 && <Line name="Before the split was kept" calls={data.unsplit} muted />}
              {!data.flows.length && !data.unsplit && <li className="text-xs text-muted">No calls yet this month.</li>}
            </ul>
          </div>
          <div>
            <p className="text-xs font-semibold text-muted">{everyone ? "By member" : "Yours"}</p>
            <ul className="mt-1 space-y-0.5">
              {everyone ? (
                data.members.map((m) => <Line key={m.id} name={m.name ?? "Former member"} team={!!m.name} calls={m.calls} bold={m.you} />)
              ) : (
                <Line name="You" calls={you?.calls ?? 0} />
              )}
              {everyone && !data.members.length && <li className="text-xs text-muted">No calls yet this month.</li>}
            </ul>
            <p className="mt-1 text-xs text-muted">Counted on the Onshape account that sent them: a shared account&rsquo;s calls are its owner&rsquo;s.</p>
          </div>
        </div>
      )}
    </details>
  );
}

// `team`: a member's name, team data the Hebrew mode leaves as it is.
function Line({ name, calls, muted = false, bold = false, team = false }: { name: string; calls: number; muted?: boolean; bold?: boolean; team?: boolean }) {
  return (
    <li className={`flex items-baseline justify-between gap-3 ${muted ? "text-muted" : "text-fg-2"} ${bold ? "font-semibold" : ""}`}>
      <span className="min-w-0 truncate" translate={team ? "no" : undefined}>
        {name}
      </span>
      <span className="shrink-0 font-mono tabular-nums">{fmt(calls)}</span>
    </li>
  );
}
