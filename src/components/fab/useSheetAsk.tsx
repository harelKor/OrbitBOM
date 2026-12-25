"use client";

import { useMemo, useState } from "react";
import type { CardPart } from "@/components/bom/types";
import { batchCut } from "@/lib/fab";
import { stockQuestion } from "@/lib/fab/stockPlan";
import { computeStatus } from "@/lib/status";
import { BatchStockWindow, type StockAsk } from "./BatchStockWindow";
import type { Batch } from "./fabModel";

// Shop Fab's sheet questions (plan/batch-stock-moves.md), for Plan and Work alike: "Which sheet?"
// once a batch's cutting starts, "Keep the offcut?" once it ends. `locked` = the parts as saved.
export function useSheetAsk(batches: Batch[], locked: CardPart[], work: boolean) {
  // Each batch with where its parts are at its machine, as saved (not as tapped), and what its sheet
  // waits for (Harel, 2026-12-24).
  const sheets = useMemo(() => {
    const all = batches.map((b) => {
      const members = locked.filter((p) => p.groups.some((g) => g.id === b.id));
      return { id: b.id, machine: b.machine, stock: b.stock, members, cut: batchCut(b.machine, members) };
    });
    return new Map(all.map((b) => [b.id, { ...b, question: stockQuestion(b, all) }]));
  }, [batches, locked]);
  // The parts this member just moved, until the page comes back with them: if that started or
  // finished their batch's cutting, its sheet is asked about here and not on everyone's phone.
  // `redo`: the ones that were waiting to be remade, which need material again.
  const [moved, setMoved] = useState<{ ids: string[]; redo: string[]; seen: CardPart[]; before: typeof sheets } | null>(null);
  const didMove = (ids: string[]) => setMoved({ ids, redo: locked.filter((p) => ids.includes(p.id) && computeStatus(p) === "Reproduction").map((p) => p.id), seen: locked, before: sheets });

  const [asked, setAsked] = useState<{ id: string; ask: StockAsk } | null>(null);
  const autoAsk = (() => {
    if (!moved || moved.seen === locked || !work) return null;
    for (const b of sheets.values()) {
      if (!b.members.some((p) => moved.ids.includes(p.id))) continue;
      // Only a question this change raised: one answered "Later" stays on the card's button.
      if (b.question && b.question !== moved.before.get(b.id)?.question) return { id: b.id, ask: b.question as StockAsk, only: undefined };
      const redo = b.members.filter((p) => moved.redo.includes(p.id) && computeStatus(p) !== "Reproduction").map((p) => p.id);
      if (redo.length && b.cut === "cutting" && b.stock?.lines.length && b.stock.lines.every((l) => !l.open && l.answer === "taken")) return { id: b.id, ask: "take" as StockAsk, only: redo };
    }
    return null;
  })();
  // The page is back and nothing is asked: a change someone else makes later isn't this member's.
  if (moved && moved.seen !== locked && !autoAsk) setMoved(null);
  const sheetOf = asked && sheets.get(asked.id);
  const stillAsked = asked && sheetOf && (asked.ask === "another" || asked.ask === "offcut" || sheetOf.question === asked.ask) ? { ...asked, only: undefined } : null;
  const stockAsk = stillAsked ?? autoAsk;
  const stockBatch = stockAsk && sheets.get(stockAsk.id);
  const close = () => {
    setAsked(null);
    setMoved(null);
  };
  const stockWindow = stockAsk && stockBatch?.stock && (
    <BatchStockWindow key={`${stockAsk.id}:${stockAsk.ask}`} batch={stockBatch} ask={stockAsk.ask} info={stockBatch.stock} only={stockAsk.only} machines={batches} onClose={close} />
  );
  return { sheets, didMove, setAsked, stockWindow };
}
