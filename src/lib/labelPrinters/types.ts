import type { Bitmap } from "@/lib/stickers/bitmap";

// The team's label printers (Harel, 2026-12-24): one shape, so the print window doesn't care which.

export type PrinterKind = "b1" | "p15";

// A label roll. `w` × `h` as the sticker is read, in mm. `gap`: cut labels, so the printer runs on
// to the next one; without it (a continuous tape) it feeds a little.
export type LabelSize = { id: string; w: number; h: number; gap: boolean; label: string };

// 203 dpi on both printers.
export const DOTS_PER_MM = 8;

export type LabelPrinterInfo = { model: string; battery: number | null; details: string[] };

export type LabelPrinter = {
  kind: PrinterKind;
  info: LabelPrinterInfo;
  connected: () => boolean;
  // Prints `copies` of one sticker and answers when they're out.
  print: (sticker: Bitmap, opts: { copies: number; size: LabelSize; density?: number }) => Promise<void>;
  disconnect: () => Promise<void>;
  onDisconnect: (run: () => void) => void;
};
