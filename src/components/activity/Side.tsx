import Link from "next/link";
import { Avatar } from "@/components/ui/Avatar";
import { LocalTime } from "@/components/ui/LocalTime";
import { pageLabel, queryLabel } from "@/lib/activity/pages";
import type { Side as SideData, Visit } from "@/lib/data/activity";
import type { Who } from "./Timeline";

const mins = (ms: number) => (ms < 60_000 ? "<1 min" : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.floor(ms / 3_600_000)} h ${Math.round((ms % 3_600_000) / 60_000)} min`);

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-surface p-3">
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">{title}</h3>
      {children}
    </section>
  );
}

// One member's day: the pages they went through, in order, and how long on each.
export function MemberDay({ name, visits, systems, areas }: { name: string; visits: Visit[]; systems: Record<string, string>; areas: { label: string; n: number }[] }) {
  const time = visits.reduce((s, v) => s + Math.max(0, v.lastAt.getTime() - v.startedAt.getTime()), 0);
  return (
    <Box title="Their day">
      <p className="mb-2 text-sm">
        <bdi translate="no" className="font-semibold">{name}</bdi>: {visits.length} pages, {mins(time)} on screen
      </p>
      {areas.length > 0 && (
        <p className="mb-2 flex flex-wrap gap-1">
          {areas.map((a) => (
            <span key={a.label} className="rounded-full bg-raised px-2 py-0.5 text-xs">
              {a.label} <span className="text-muted tabular-nums">{a.n}</span>
            </span>
          ))}
        </p>
      )}
      {!visits.length ? (
        <p className="text-sm text-muted">No pages that day.</p>
      ) : (
        <ol className="max-h-[28rem] space-y-0.5 overflow-y-auto text-sm">
          {visits.map((v) => {
            const filters = queryLabel(v.path);
            return (
              <li key={v.id} className="flex min-w-0 items-baseline gap-2">
                <span className="w-12 shrink-0 text-xs text-muted tabular-nums">
                  <LocalTime at={v.startedAt.toISOString()} style="medium" />
                </span>
                <Link href={v.path} prefetch={false} className="min-w-0 flex-1 truncate hover:underline" title={v.path}>
                  {v.opened && <span className="text-ok">● </span>}
                  {pageLabel(v.path, systems)}
                  {filters && <span className="text-muted"> · {filters}</span>}
                </Link>
                <span className="shrink-0 text-xs text-muted tabular-nums">{mins(v.lastAt.getTime() - v.startedAt.getTime())}</span>
              </li>
            );
          })}
        </ol>
      )}
    </Box>
  );
}

// What the app saw that day: who was in it, Onshape calls, outside services, pushes, errors.
export function SideColumn({ side, who, memberHref }: { side: SideData; who: Record<string, Who>; memberHref: (id: string) => string }) {
  const calls = new Map<string, { total: number; flows: [string, number][] }>();
  for (const o of side.onshape) {
    const c = calls.get(o.memberId) ?? { total: 0, flows: [] };
    c.total += o.calls;
    c.flows.push([o.flow, o.calls]);
    calls.set(o.memberId, c);
  }
  const callRows = [...calls.entries()].sort((a, b) => b[1].total - a[1].total);
  return (
    <div className="space-y-3">
      <Box title="Who used the app">
        {!side.activeMembers.length ? (
          <p className="text-sm text-muted">Nobody.</p>
        ) : (
          <ul className="space-y-1">
            {side.activeMembers.map((a) => (
              <li key={a.memberId}>
                <Link href={memberHref(a.memberId)} scroll={false} className="flex min-w-0 items-center gap-2 rounded-lg px-1 py-0.5 text-sm hover:bg-raised">
                  <Avatar name={who[a.memberId]?.name ?? "?"} src={who[a.memberId]?.avatar ?? null} size={22} />
                  <span translate="no" dir="auto" className="min-w-0 flex-1 truncate">{who[a.memberId]?.name ?? "Someone"}</span>
                  <span className="shrink-0 text-xs text-muted tabular-nums">
                    <LocalTime at={a.first.toISOString()} style="medium" /> – <LocalTime at={a.last.toISOString()} style="medium" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Box>
      <Box title="Onshape calls">
        {!callRows.length ? (
          <p className="text-sm text-muted">None.</p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {callRows.map(([id, c]) => (
              <li key={id}>
                <p className="flex items-baseline gap-2">
                  <span translate="no" dir="auto" className="min-w-0 flex-1 truncate">{who[id]?.name ?? "Background"}</span>
                  <span className="font-semibold tabular-nums">{c.total}</span>
                </p>
                <p className="truncate text-xs text-muted" translate="no">
                  {c.flows.map(([f, n]) => `${f} ${n}`).join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Box>
      <Box title="Outside services">
        <ul className="space-y-0.5 text-sm">
          {side.services.map((s) => (
            <li key={s.service} className="flex justify-between gap-2">
              <span translate="no">{s.service}</span>
              <span className="tabular-nums">{s.calls}</span>
            </li>
          ))}
          <li className="flex justify-between gap-2">
            <span>Notifications sent</span>
            <span className="tabular-nums">{side.pushes}</span>
          </li>
        </ul>
      </Box>
      <Box title="Errors">
        {!side.errors.length ? (
          <p className="text-sm text-ok">None.</p>
        ) : (
          <ul className="space-y-1 text-xs">
            {side.errors.map((e, i) => (
              <li key={i} className="min-w-0">
                <p className="truncate text-bad" translate="no" title={e.message}>{e.message}</p>
                <p className="truncate text-muted">
                  <LocalTime at={e.at.toISOString()} style="medium" />
                  {e.path && <span translate="no"> · {e.path}</span>}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Box>
    </div>
  );
}
