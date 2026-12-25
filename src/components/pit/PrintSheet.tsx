"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import type { PitEvent, PitLine } from "@/lib/data/pit";
import { STAGES } from "@/lib/pit/stages";
import { bySection } from "@/lib/pit/view";
import { matchText } from "./SpareNote";

// The list on paper: at the competition nobody uses the app (Harel, 2026-12-24), so the printed list
// is what the pit crew checks. It sits beside the app in <body>, which prints alone (globals.css,
// "Printing the pit list"); what's already ticked prints ticked.
export function PrintSheet({ event, lines, onDone }: { event: PitEvent; lines: PitLine[]; onDone: () => void }) {
  useEffect(() => {
    window.addEventListener("afterprint", onDone);
    // After the browser has laid the sheet out.
    const t = setTimeout(() => window.print(), 50);
    return () => {
      clearTimeout(t);
      window.removeEventListener("afterprint", onDone);
    };
  }, [onDone]);
  const lists = [
    { title: "Spares", lines: lines.filter((l) => l.list === "spares") },
    { title: "Tools", lines: lines.filter((l) => l.list === "tools") },
  ].filter((l) => l.lines.length);
  return createPortal(
    <div className="print-sheet">
      {lists.map((l) => (
        <section key={l.title}>
          <table>
            <thead>
              <tr>
                <th>
                  <span>{l.title}</span>: <span translate="no">{event.name}</span>
                </th>
                <th>Quantity</th>
                <th>Packed in</th>
                {STAGES.map((s) => (
                  <th key={s.key}>{s.label}</th>
                ))}
              </tr>
            </thead>
            {bySection(l.lines).map((s) => (
              <tbody key={s.name ?? ""}>
                <tr className="print-heading">
                  <th colSpan={6}>{s.name === null ? "Other" : <span translate="no">{s.name}</span>}</th>
                </tr>
                {s.lines.map((line) => {
                  const match = line.spare && matchText(line.spare);
                  return (
                    <tr key={line.key}>
                      <td dir="auto">
                        <span translate="no">{line.name}</span>
                        {match && match.tone !== "good" && <small>{match.text}</small>}
                      </td>
                      <td dir="auto" translate="no">
                        {line.amount}
                      </td>
                      <td dir="auto" translate="no">
                        {line.box}
                      </td>
                      {STAGES.map((st) => (
                        <td key={st.key}>
                          <span className="print-box">{line.ticks[st.key] ? "✓" : ""}</span>
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </section>
      ))}
    </div>,
    document.body,
  );
}
