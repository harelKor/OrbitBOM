"use client";

import { useState } from "react";
import type { CardPart } from "@/components/bom/types";
import { QaChecklist } from "@/components/qa/QaChecklist";
import { ModeProvider } from "@/components/shell/ModeContext";
import type { DrawingResponse } from "@/lib/drawing/download";
import type { Part } from "@/lib/drawing/read";
import { PROTOTYPE_LINE } from "@/lib/qa/checklist";
import type { PartQa } from "@/lib/qa/qa";

type Kind = "made" | "bought" | "watching" | "prototype";
const KINDS: [Kind, string][] = [
  ["made", "Made part"],
  ["bought", "Bought part, no drawing"],
  ["watching", "Not waiting for QA"],
  ["prototype", "A prototype's part"],
];
const cardPart = (kind: Kind) => ({ id: `dev-${kind}`, displayName: kind === "bought" ? "Bearing 8×16×5" : "1690-27-411-01A Plate", classification: kind === "bought" ? "cots" : "inhouse", quantity: 4, thumbUrl: kind === "bought" ? "/categories/bearings.png" : null, files: [], groups: [] }) as unknown as CardPart;

export function SandboxQa({ part, lines, off }: { part: Part } & Pick<PartQa, "lines" | "off">) {
  const [open, setOpen] = useState<Kind | null>(null);
  // Answers the window's two reads from here instead of the server.
  const [ready] = useState(() => {
    if (typeof window === "undefined" || process.env.NODE_ENV === "production") return false;
    const real = window.fetch;
    window.fetch = (input, init) => {
      const [, kind, what] = /^\/api\/parts\/dev-(\w+)\/(qa|drawing)$/.exec(String(input)) ?? [];
      if (!kind) return real(input, init);
      const qa: PartQa = {
        waiting: kind !== "watching",
        stage: kind === "bought" ? "bought" : "final",
        round: "dev",
        pieces: { count: 4, failed: 4, again: kind === "bought" ? "order" : "make" },
        drawing: { app: kind !== "bought", file: null },
        quick: kind === "prototype",
        lines: kind === "prototype" ? [PROTOTYPE_LINE] : kind === "bought" ? [{ key: "t:1", text: "It's the right part", from: "list" }] : lines,
        own: kind !== "made" && kind !== "watching" ? [] : lines.filter((l) => l.from === "part").map((l) => ({ id: l.key.slice(2), text: l.text, ai: l.ai })),
        off: kind !== "made" && kind !== "watching" ? [] : off,
        last: [{ at: "2026-12-20T10:00:00Z", outcome: "Reproduction", by: "Checker", note: "Bore too tight", failed: ["Thickness"], pieces: { failed: 1, of: 4 } }],
      };
      const drawing: Partial<DrawingResponse> = { part, edits: {}, title: { name: "1690-27-411-01A Plate", material: "Aluminium 6061", quantity: 4, processes: ["CNC"] }, outdated: false, others: [], fitParts: [] };
      return Promise.resolve(new Response(JSON.stringify(what === "qa" ? qa : drawing)));
    };
    return true;
  });
  return (
    <ModeProvider initial="edit" isAdmin>
      <main className="flex min-h-screen flex-wrap items-start gap-2 bg-ink p-4" data-ready={ready || undefined} suppressHydrationWarning>
        {KINDS.map(([k, label]) => (
          <button key={k} type="button" className="btn-primary" onClick={() => setOpen(k)}>
            {label}
          </button>
        ))}
        {open && <QaChecklist key={open} part={cardPart(open)} checkTo="In Stock" onClose={() => setOpen(null)} onDone={() => setOpen(null)} />}
      </main>
    </ModeProvider>
  );
}
