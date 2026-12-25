"use client";

import { useState } from "react";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { Dialog } from "@/components/Dialog";
import { neededInRobot } from "@/lib/assembly/inRobot";
import { itemKey } from "@/lib/assembly/copies";
import type { Place } from "@/lib/assembly/groups";
import type { Book } from "@/lib/assembly/view";
import type { AssemblyData, AssemblyPart } from "@/lib/data/assembly";
import { Thumb } from "./PartSearch";
import { RobotCount } from "./RobotCount";

const isIn = (p: AssemblyPart) => (p.stock?.inRobot ?? 0) >= neededInRobot({ quantity: p.qty });

// A place's parts that can go in a robot (a spare copy, with no stock here, never does).
export function partsOf(book: Book, data: AssemblyData, place: Place): AssemblyPart[] {
  const keys = place.sub ? new Set(book.keys(place).map(itemKey)) : null;
  return data.parts.filter((p) => p.stock && (!place.systemId || p.systemId === place.systemId) && (!keys || keys.has(p.key)));
}
export const robotProgress = (parts: AssemblyPart[]) => ({ done: parts.filter(isIn).length, total: parts.length });

// Every part of the robot, a system or a sub-assembly with its In Robot count, the ones no step
// names too (Harel, 2026-12-25: it was a page of its own, Assembly parts). A tap opens the part.
export function PartsWindow({ book, data, place, title, canWork, onClose }: { book: Book; data: AssemblyData; place: Place; title: string; canWork: boolean; onClose: () => void }) {
  const parts = partsOf(book, data, place);
  const { done, total } = robotProgress(parts);
  const [query, setQuery] = useState("");
  // The list keeps the order it opened with: a part counted in stays under the finger.
  const [order] = useState(() => new Map(parts.map((p) => [p.id, isIn(p) ? 2 : p.stock!.inStock ? 0 : 1])));
  const [left, setLeft] = useState(false);
  const words = query.trim().toLowerCase().split(/\s+/);
  const shown = parts.filter((p) => {
    const text = `${p.name} ${p.number ?? ""}`.toLowerCase();
    return words.every((w) => text.includes(w)) && (!left || order.get(p.id) !== 2);
  });
  const groups = new Map<string, { name: string | null; parts: AssemblyPart[] }>();
  for (const p of shown) {
    const key = place.systemId ? (place.sub ?? p.sub ?? "") : p.systemId;
    const name = !place.systemId ? book.systemName(p.systemId) : !place.sub && p.sub ? book.subName(p.systemId, p.sub) : null;
    if (!groups.has(key)) groups.set(key, { name, parts: [] });
    groups.get(key)!.parts.push(p);
  }
  for (const g of groups.values()) g.parts.sort((a, b) => (order.get(a.id) ?? 1) - (order.get(b.id) ?? 1) || (a.number ?? a.name).localeCompare(b.number ?? b.name));
  // As the page lists them: systems, or a system's own parts and then its sub-assemblies.
  const at = (key: string) => (place.systemId ? (book.systems.find((s) => s.id === place.systemId)?.subs ?? []).findIndex((x) => x.code === key) : book.systems.findIndex((s) => s.id === key));
  const sections = [...groups].sort(([a], [b]) => at(a) - at(b));
  return (
    <Dialog
      open
      onClose={onClose}
      sheet
      title={
        <>
          <span>Parts</span>{" "}
          <span translate="no" className="font-normal text-muted">
            {title}
          </span>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted tabular-nums">{`${done} of ${total} in the robot`}</span>
          <span className="flex-1" />
          <button className={`h-9 px-3 text-sm ${left ? "btn-primary" : "btn"}`} aria-pressed={left} onClick={() => setLeft((v) => !v)}>
            Only what&apos;s left
          </button>
        </div>
        <input type="search" className="input w-full" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search parts" />
        {sections.map(([key, g]) => (
          <section key={key}>
            {groups.size > 1 && (
              <h3 translate={g.name ? "no" : undefined} className="mb-1 font-semibold">
                {g.name ?? "In the system"}
              </h3>
            )}
            <ul className="divide-y divide-line">
              {g.parts.map((p) => (
                <li key={p.id} className="flex items-center gap-2 py-1">
                  <button type="button" onClick={() => void openPartWindow(p.id)} className="press flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-1 py-1 text-left hover:bg-raised pointer-coarse:min-h-11">
                    <Thumb url={p.thumbUrl} small />
                    <span className="min-w-0 flex-1">
                      <span translate="no" className="line-clamp-2 text-[0.9375rem] leading-snug">
                        {p.name}
                      </span>
                      {p.number && <span className="block truncate font-mono text-xs text-subtle">{p.number}</span>}
                    </span>
                  </button>
                  {p.stock!.inStock || p.stock!.inRobot > 0 ? <RobotCount part={p} canWork={canWork} /> : <span className="shrink-0 text-xs font-semibold text-amber-600">{p.stock!.status}</span>}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {!shown.length && <p className="text-sm text-muted">{parts.length ? "No parts match." : "No parts here yet."}</p>}
      </div>
    </Dialog>
  );
}
