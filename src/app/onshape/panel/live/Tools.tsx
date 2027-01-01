"use client";

import { useState } from "react";
import type { Place } from "@/lib/panel/bridge";
import type { Live } from "@/lib/panel/live";

type Tool = { label: string; sub: string; on: () => void; lit?: boolean };

// What OrbitParts can do on the open tab, behind one button of the strip (Harel, 2027-01-01).
export function Tools({ live, kind, wholeRobot, neighbours, onNeighbours, onPage }: { live: Live | null; kind: Place["kind"]; wholeRobot: boolean; neighbours: boolean; onNeighbours: () => void; onPage: (page: string) => void }) {
  const [open, setOpen] = useState(false);
  const system = live?.link?.systemId;
  const tools: Tool[] = [
    ...(wholeRobot ? [{ label: "Systems", sub: "Insert and update systems in the robot", on: () => onPage("robot") }] : []),
    ...(live?.link ? [{ label: "Updates", sub: "What an update changes, on the model", on: () => onPage("changes") }] : []),
    { label: "Links", sub: "Derives: which version, update them all", on: () => onPage("links") },
    ...(live?.robot && !wholeRobot ? [{ label: "Neighbours", sub: "See other systems around this one", on: onNeighbours, lit: neighbours }] : []),
    ...(system && live?.link?.model === "final" && kind === "assembly" ? [{ label: "Names", sub: "Give parts their numbers on the model", on: () => onPage("names") }] : []),
    { label: "Insert", sub: "Parts from a robot or the shelf", on: () => onPage("insert") },
    ...(live?.link ? [{ label: "All comments", sub: "The list, one after the other", on: () => onPage("comments") }] : []),
  ];
  return (
    <>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="btn h-8 shrink-0 px-2.5 text-xs active:scale-[0.98]">
        Tools
      </button>
      {open && (
        <div className="order-first -mx-3 -mt-1.5 w-[calc(100%+1.5rem)] basis-full border-b border-line p-1.5">
          {tools.map((t) => (
            <button
              key={t.label}
              onClick={() => {
                setOpen(false);
                t.on();
              }}
              className={`flex min-h-9 w-full items-baseline gap-2 rounded-md px-2 py-1.5 text-start hover:bg-raised ${t.lit ? "text-accent" : ""}`}
            >
              <b className="shrink-0">{t.label}</b>
              <span className="truncate text-xs text-muted">{t.sub}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}
