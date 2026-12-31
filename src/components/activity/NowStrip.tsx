"use client";

import { useEffect, useState } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { setFollowing } from "@/components/shell/follow";
import { pageLabel, queryLabel } from "@/lib/activity/pages";
import type { NowTab } from "@/lib/presence/app";

const EVERY_MS = 5000;
const IDLE_MS = 2 * 60_000;

const ago = (ms: number) => (ms < 60_000 ? "just now" : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.floor(ms / 3_600_000)} h ${Math.round((ms % 3_600_000) / 60_000)} min`);

// Who is in the app right now, tab by tab, each with Follow (Harel, 2026-12-31). Asks every 5 s.
export function NowStrip({ systems, onPick }: { systems: Record<string, string>; onPick?: (memberId: string) => void }) {
  const [tabs, setTabs] = useState<NowTab[] | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    let live = true;
    const ask = async () => {
      if (document.visibilityState !== "visible") return;
      const r = await fetch("/api/activity/now", { cache: "no-store" }).catch(() => null);
      const d = r?.ok ? ((await r.json().catch(() => null)) as { now: number; tabs: NowTab[] } | null) : null;
      if (live && d) {
        setTabs(d.tabs);
        setNow(d.now);
      }
    };
    void ask();
    const t = setInterval(ask, EVERY_MS);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);

  return (
    <section className="space-y-2">
      <h2 className="flex items-baseline gap-2 text-sm font-semibold text-fg-2">
        In the app now
        {tabs && <span className="text-xs font-normal text-muted tabular-nums">{new Set(tabs.map((t) => t.memberId)).size}</span>}
      </h2>
      {!tabs ? (
        <div className="skeleton h-20 w-full" />
      ) : !tabs.length ? (
        <p className="rounded-lg border border-line bg-surface px-3 py-4 text-sm text-muted">Nobody else has the app open.</p>
      ) : (
        <ul className="flex snap-x gap-2 overflow-x-auto pb-1">
          {tabs.map((t) => {
            const idle = t.hidden || now - t.at > IDLE_MS;
            const filters = queryLabel(t.path);
            return (
              <li key={t.tab} className={`w-60 shrink-0 snap-start rounded-xl border border-line bg-surface p-3 ${idle ? "opacity-55" : ""}`}>
                <button type="button" className="press flex w-full min-w-0 items-center gap-2 text-left" onClick={() => onPick?.(t.memberId)} title="This member's day">
                  <span className="relative">
                    <Avatar name={t.name} src={t.avatar} size={32} />
                    <span aria-hidden className={`absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full border-2 border-surface ${idle ? "bg-faint" : "bg-emerald-500"}`} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span translate="no" dir="auto" className="block truncate text-sm font-semibold">{t.name}</span>
                    <span className="block truncate text-xs text-muted">
                      {t.device === "phone" ? "Phone" : "PC"} · {t.hidden ? "in the background" : `here ${ago(now - t.since)}`}
                    </span>
                  </span>
                </button>
                <p className="mt-2 truncate text-sm" title={t.path}>
                  {pageLabel(t.path, systems)}
                  {filters && <span className="text-muted"> · {filters}</span>}
                </p>
                <button type="button" className="btn btn-primary mt-2 h-8 w-full justify-center text-xs active:scale-[0.98]" onClick={() => setFollowing({ tab: t.tab, name: t.name })}>
                  Follow
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
