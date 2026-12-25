"use client";

import { useSyncExternalStore } from "react";
import { canPrintHere, connectPrinter, stickerDots, type LabelPrinter, type LabelSize, type PrinterKind } from "@/lib/labelPrinters";
import type { StickerContent } from "@/lib/stickers/layout";

// The connected label printers, for as long as the page stays open: the browser asks which device
// once, then every print window uses the same connection.
let connected: Partial<Record<PrinterKind, LabelPrinter>> = {};
const listeners = new Set<() => void>();
function set(kind: PrinterKind, printer: LabelPrinter | undefined) {
  connected = { ...connected, [kind]: printer };
  listeners.forEach((run) => run());
}
const subscribe = (run: () => void) => {
  listeners.add(run);
  return () => listeners.delete(run);
};
const NONE = {};
export const usePrinter = (kind: PrinterKind): LabelPrinter | undefined => useSyncExternalStore(subscribe, () => connected, () => NONE as typeof connected)[kind];

// Whether this browser prints to label printers at all; true on the server, so a page doesn't start
// with a warning most computers won't need.
export const useCanPrintHere = () => useSyncExternalStore(() => () => {}, canPrintHere, () => true);

// The connected one, else the browser's list of devices (only straight from a tap). Null: closed.
export async function ensurePrinter(kind: PrinterKind): Promise<LabelPrinter | null> {
  const have = connected[kind];
  if (have?.connected()) return have;
  const printer = await connectPrinter(kind);
  if (!printer) return null;
  printer.onDisconnect(() => connected[kind] === printer && set(kind, undefined));
  set(kind, printer);
  return printer;
}

export async function disconnectPrinter(kind: PrinterKind) {
  await connected[kind]?.disconnect();
  set(kind, undefined);
}

// The drawing code (with the QR maker) loads at the first sticker.
export const loadDraw = () => import("@/lib/stickers/draw");

export async function printSticker(printer: LabelPrinter, content: StickerContent, copies: number, size: LabelSize, withQr: boolean) {
  const { stickerBitmap } = await loadDraw();
  const { w, h } = stickerDots(printer.kind, size);
  await printer.print(stickerBitmap(content, w, h, withQr), { copies, size });
}

// What went wrong in words a member can act on.
export function printError(err: unknown): string {
  const text = err instanceof Error ? err.message : "";
  if (err instanceof DOMException && err.name === "SecurityError") return "The browser blocked Bluetooth on this page. Allow it in the site's settings.";
  if (err instanceof DOMException && err.name === "NotFoundError") return "Bluetooth is off, or this computer has none.";
  if (/disconnect|closed|gatt/i.test(text)) return "The printer disconnected. Check that it's on and close by, and that no other phone or computer is connected to it.";
  return `The printer didn't print.${text ? ` ${text}` : ""}`;
}
