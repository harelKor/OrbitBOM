"use client";

import Link from "next/link";
import { getMachine } from "@/config/machines";
import type { Team } from "@/config/teams";
import { LocalTime } from "@/components/ui/LocalTime";
import type { MemberStats as Stats } from "@/lib/members/stats";

// What a member did (Harel, 2027-01-02): the numbers, the last 12 weeks, their machines and last batches.
export function MemberStats({ stats, team }: { stats: Stats; team: Team | null }) {
  const numbers = [
    { label: "Parts made", n: stats.made, main: team === "build" },
    { label: "Batches finished", n: stats.batches, main: team === "build" },
    { label: "Parts released", n: stats.released, main: team === "cad" },
    { label: "Assembly steps", n: stats.steps, main: false },
    { label: "QAs done", n: stats.qa, main: false },
  ].filter((x) => x.n > 0 || x.main);
  const most = Math.max(...stats.weeks);
  const top = stats.machines[0]?.pieces ?? 1;
  if (!numbers.length) return <p className="text-sm text-subtle">Nothing recorded yet.</p>;
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {numbers.map((x) => (
          <div key={x.label} className="flex flex-col-reverse rounded-lg bg-raised px-3 py-2">
            <dt className="text-xs text-muted">{x.label}</dt>
            <dd className="text-xl font-bold tabular-nums">{x.n}</dd>
          </div>
        ))}
      </dl>
      {most > 0 && (
        <div>
          <div className="mb-1 flex justify-between text-xs text-muted">
            <span>Parts made, last 12 weeks</span>
            <span className="tabular-nums">{stats.weeks.reduce((a, b) => a + b, 0)}</span>
          </div>
          {/* Oldest on the left, this week on the right, in both languages. */}
          <div dir="ltr" className="flex h-14 items-end gap-1" aria-hidden>
            {stats.weeks.map((n, i) => (
              <div key={i} title={String(n)} className={`flex-1 rounded-sm ${n ? "bg-accent" : "bg-line"}`} style={{ height: n ? `${Math.max(8, (n / most) * 100)}%` : 2 }} />
            ))}
          </div>
        </div>
      )}
      {stats.machines.length > 0 && (
        <ul className="space-y-1.5">
          {stats.machines.map((m) => (
            <li key={m.id} className="flex items-center gap-2 text-sm">
              <span className="w-24 shrink-0 truncate">{getMachine(m.id)?.name ?? m.id}</span>
              <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-raised">
                <span className="block h-full rounded-full bg-accent" style={{ width: `${(m.pieces / top) * 100}%` }} />
              </span>
              <span className="w-9 shrink-0 text-end font-semibold tabular-nums">{m.pieces}</span>
            </li>
          ))}
        </ul>
      )}
      {stats.recent.length > 0 && (
        <div>
          <h3 className="mb-1 text-xs text-muted">Last batches</h3>
          <ul className="divide-y divide-line text-sm">
            {stats.recent.map((b) => {
              const line = (
                <>
                  <span className="w-11 shrink-0 text-muted tabular-nums">
                    <LocalTime at={b.at} style="slash" />
                  </span>
                  <span translate="no" dir="auto" className="min-w-0 flex-1 truncate">{[b.stock, getMachine(b.machine)?.name].filter(Boolean).join(" · ")}</span>
                  {b.done ? <span className="shrink-0 font-semibold tabular-nums">{b.pieces}</span> : <span className="shrink-0 text-info">In process</span>}
                </>
              );
              const row = "flex min-h-9 items-center gap-2 py-1";
              return (
                <li key={b.id}>
                  {b.done ? (
                    <div className={row}>{line}</div>
                  ) : (
                    <Link href={`/robots/${b.robotId}/fab?batch=${b.id}`} className={`${row} hover:text-accent`}>
                      {line}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
