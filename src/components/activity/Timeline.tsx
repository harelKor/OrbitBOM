"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { LocalTime } from "@/components/ui/LocalTime";
import { pageLabel } from "@/lib/activity/pages";

export type Row = {
  key: string;
  at: string;
  startedAt: string | null;
  memberId: string | null;
  area: string;
  areaLabel: string;
  what: string;
  subject: string | null;
  detail: string | null;
  count: number;
  link: string | null;
  ai: string | null;
};
export type Who = { name: string; avatar: string | null };

const TONE: Record<string, string> = {
  bom: "bg-sky-500",
  fab: "bg-orange-500",
  qa: "bg-emerald-500",
  stock: "bg-amber-500",
  assembly: "bg-violet-500",
  cad: "bg-blue-600",
  onshape: "bg-indigo-500",
  claude: "bg-fuchsia-500",
  issues: "bg-rose-500",
  pit: "bg-teal-500",
  deletes: "bg-red-600",
  admin: "bg-slate-500",
  app: "bg-faint",
};

const hourOf = (iso: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23" }).format(new Date(iso));

// Everything done in the range, newest first, cut into hours; a search narrows it on the device.
export function Timeline({ rows, who, systems, full }: { rows: Row[]; who: Record<string, Who>; systems: Record<string, string>; full: boolean }) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase();
    if (!words) return rows;
    return rows.filter((r) => [r.what, r.subject, r.detail, r.ai, r.areaLabel, r.memberId ? who[r.memberId]?.name : ""].some((t) => t?.toLowerCase().includes(words)));
  }, [q, rows, who]);
  const hours = useMemo(() => {
    const out: { hour: string; rows: Row[] }[] = [];
    for (const r of shown) {
      const h = hourOf(r.at);
      if (out.at(-1)?.hour !== h) out.push({ hour: h, rows: [] });
      out.at(-1)!.rows.push(r);
    }
    return out;
  }, [shown]);

  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-semibold text-fg-2">What was done</h2>
        <span className="text-xs text-muted tabular-nums">{shown.length}</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search what was done" className="input ml-auto h-9 w-48 text-sm sm:w-64" />
      </div>
      {!shown.length ? (
        <p className="rounded-lg border border-line bg-surface px-3 py-6 text-center text-sm text-muted">Nothing recorded here.</p>
      ) : (
        <ol className="space-y-4">
          {hours.map((h) => (
            <li key={h.hour + h.rows[0].key}>
              <p className="sticky top-[var(--topbar-h)] z-10 mb-1 bg-ink/90 py-1 text-xs font-semibold text-muted tabular-nums backdrop-blur">{h.hour}:00</p>
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
                {h.rows.map((r) => {
                  const m = r.memberId ? who[r.memberId] : null;
                  const body = (
                    <div className="flex min-w-0 items-start gap-2.5 px-3 py-2">
                      <Avatar name={m?.name ?? "?"} src={m?.avatar ?? null} size={28} />
                      <div className="min-w-0 flex-1">
                        <p className="flex min-w-0 items-baseline gap-1.5 text-sm">
                          <span translate="no" dir="auto" className="truncate font-semibold">{m?.name ?? "Someone"}</span>
                          {r.ai && <span className="shrink-0 text-xs text-muted">through <bdi translate="no">{r.ai}</bdi></span>}
                          <span className="ml-auto shrink-0 text-xs text-muted tabular-nums"><LocalTime at={r.at} style={full ? "medium" : "ago"} /></span>
                        </p>
                        <p className="flex min-w-0 items-center gap-1.5 text-sm">
                          <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${TONE[r.area] ?? "bg-faint"}`} title={r.areaLabel} />
                          <span className="shrink-0">{r.what}</span>
                          {r.subject && <span translate="no" dir="auto" className="min-w-0 truncate text-fg-2">{r.subject}</span>}
                          {r.count > 1 && <span className="shrink-0 rounded-full bg-raised px-1.5 text-xs text-muted tabular-nums">+{r.count - 1}</span>}
                        </p>
                        {(r.detail || r.link) && (
                          <p className="truncate text-xs text-muted">
                            {r.detail && <span translate="no">{r.detail}</span>}
                            {r.detail && r.link && " · "}
                            {r.link && pageLabel(r.link, systems)}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                  return (
                    <li key={r.key}>
                      {r.link ? (
                        <Link href={r.link} prefetch={false} className="block hover:bg-raised active:bg-raised">
                          {body}
                        </Link>
                      ) : (
                        body
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
