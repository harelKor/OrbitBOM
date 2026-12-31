"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Chip } from "@/components/ui/Chip";

type Opt = { id: string; label: string };

// The day, the member and the area, kept in the address so Back works and a view can be bookmarked.
export function Filters({ day, today, members, areas }: { day: string; today: string; members: Opt[]; areas: Opt[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const go = (key: string, value: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    router.push(`/activity${next.size ? `?${next}` : ""}`, { scroll: false });
  };
  const shift = (by: number) => {
    const d = new Date(`${day}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + by);
    const v = d.toISOString().slice(0, 10);
    go("day", v === today ? null : v);
  };
  const area = params.get("area");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <button type="button" className="btn h-9 w-9 justify-center px-0" aria-label="Day before" onClick={() => shift(-1)}>
            ‹
          </button>
          <input type="date" value={day} max={today} onChange={(e) => go("day", e.target.value && e.target.value !== today ? e.target.value : null)} className="input h-9 w-40 text-sm tabular-nums" />
          <button type="button" className="btn h-9 w-9 justify-center px-0" aria-label="Day after" disabled={day >= today} onClick={() => shift(1)}>
            ›
          </button>
          {day !== today && (
            <button type="button" className="btn h-9 text-sm" onClick={() => go("day", null)}>
              Today
            </button>
          )}
        </div>
        <select value={params.get("member") ?? ""} onChange={(e) => go("member", e.target.value || null)} className="input h-9 min-w-0 flex-1 text-sm sm:max-w-56" translate="no">
          <option value="">Everyone</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </div>
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        <Chip on={!area} className="shrink-0" onClick={() => go("area", null)}>
          All
        </Chip>
        {areas.map((a) => (
          <Chip key={a.id} on={area === a.id} className="shrink-0" onClick={() => go("area", area === a.id ? null : a.id)}>
            {a.label}
          </Chip>
        ))}
      </div>
    </div>
  );
}
