"use client";

import { partTitle, type CardPart } from "@/components/bom/types";
import { askConfirm } from "@/components/ui/useConfirm";
import { isDone } from "@/lib/status";

// Before names are applied: asks when some of the parts have a drawing or are being made. Drawings are matched
// to Onshape drawing tabs by code (drawing/drawingMatch.ts). True = go on.
export async function confirmRename(parts: CardPart[]): Promise<boolean> {
  const made = parts.filter((p) => p.hasDrawing || p.fabFinishedAt || isDone(p) || p.doneProcess1 > 0);
  return (
    !made.length ||
    askConfirm({
      title: `Rename ${parts.length} part${parts.length === 1 ? "" : "s"}?`,
      body: `${made.length} of them already ${made.length === 1 ? "has a drawing or is" : "have drawings or are"} being made (${made
        .slice(0, 3)
        .map(partTitle)
        .join(", ")}${made.length > 3 ? ", …" : ""}). Their Onshape drawing tabs keep the old code until someone renames them.`,
      confirm: "Rename",
    })
  );
}
