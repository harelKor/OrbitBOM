"use client";

import { lazy, Suspense, useEffect, useState } from "react";
import type { CardPart } from "@/components/bom/types";
import { computeStatus } from "@/lib/status";

// The sticker window (Harel, 2026-12-24, plan/part-stickers.md), opened from a part's or a batch's
// Download menu and an item window's printer icon. Mounted once in the shell: the menu it was opened
// from closes under it. Its contents load the first time.
const PrintWindow = lazy(() => import("./PrintWindow").then((m) => ({ default: m.PrintWindow })));

export type PrintRequest = { kind: "part" | "item" | "place"; ids: string[] };
const PRINT_EVENT = "orbit:print-stickers";
export const printStickers = (request: PrintRequest) => window.dispatchEvent(new CustomEvent<PrintRequest>(PRINT_EVENT, { detail: request }));

// Made parts once released: before that nothing says which version the shop makes (the server checks too).
export const hasSticker = (part: CardPart) => part.classification !== "cots" && !!part.fabLock && computeStatus(part) !== "Not Started";
// A merged card stands for several parts: each gets its own sticker, with its own amount.
export const stickerIds = (parts: CardPart[]) => parts.filter(hasSticker).flatMap((p) => p.memberIds ?? [p.id]);

export function StickerHost() {
  const [request, setRequest] = useState<PrintRequest | null>(null);
  useEffect(() => {
    const on = (e: Event) => setRequest((e as CustomEvent<PrintRequest>).detail);
    window.addEventListener(PRINT_EVENT, on);
    return () => window.removeEventListener(PRINT_EVENT, on);
  }, []);
  return request ? (
    <Suspense fallback={null}>
      <PrintWindow key={request.ids.join()} request={request} onClose={() => setRequest(null)} />
    </Suspense>
  ) : null;
}
