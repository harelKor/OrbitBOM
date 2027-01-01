"use client";

import { hubOf, type DocLinks } from "@/lib/panel/links";
import type { Dest } from "@/lib/panel/linksRun";

// Which tab the parts go to: one of the document's Part Studios, or a new one.
export type Chosen = { eid: string } | { name: string };
const NEW = ["Plates", "Prints"];

export const destOf = (doc: DocLinks, c: Chosen): Dest | null => {
  if ("name" in c) return c.name.trim() ? { name: c.name.trim() } : null;
  const t = doc.tabs.find((x) => x.eid === c.eid);
  return t ? { eid: t.eid, name: t.name } : null;
};
// The open tab, if parts can go there, else the first that can.
export const firstDest = (doc: DocLinks, open: string | undefined): Chosen => {
  const studios = doc.tabs.filter((t) => t.studio && t.eid !== hubOf(doc)?.eid);
  const t = studios.find((x) => x.eid === open) ?? studios[0];
  return t ? { eid: t.eid } : { name: NEW[0] };
};

export function DestPick({ doc, value, onChange }: { doc: DocLinks; value: Chosen; onChange: (c: Chosen) => void }) {
  const studios = doc.tabs.filter((t) => t.studio && t.eid !== hubOf(doc)?.eid);
  const fresh = NEW.filter((n) => !doc.tabs.some((t) => t.name.trim().toLowerCase() === n.toLowerCase()));
  const typed = "name" in value && !fresh.includes(value.name);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex min-w-0 flex-1 items-center gap-2">
        <span className="shrink-0 text-muted">Into</span>
        <select
          value={"eid" in value ? value.eid : typed ? "new:" : `new:${value.name}`}
          onChange={(e) => onChange(e.target.value.startsWith("new:") ? { name: e.target.value.slice(4) } : { eid: e.target.value })}
          className="input min-w-0 flex-1"
        >
          {studios.map((t) => (
            <option key={t.eid} value={t.eid} translate="no">
              {t.name}
            </option>
          ))}
          {fresh.map((n) => (
            <option key={n} value={`new:${n}`}>
              New tab: {n}
            </option>
          ))}
          <option value="new:">New tab…</option>
        </select>
      </label>
      {typed && <input value={value.name} onChange={(e) => onChange({ name: e.target.value })} maxLength={80} dir="auto" placeholder="The new tab's name" aria-label="The new tab's name" className="input w-full" />}
    </div>
  );
}
