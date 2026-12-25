import { DOTS_PER_MM, type LabelPrinter, type LabelSize, type PrinterKind } from "./types";

export { DOTS_PER_MM } from "./types";
export type { LabelPrinter, LabelSize, PrinterKind } from "./types";

const cut = (w: number, h: number): LabelSize => ({ id: `${w}x${h}`, w, h, gap: true, label: `${w} × ${h} mm` });
const tape = (w: number, h: number): LabelSize => ({ id: `${w}x${h}-tape`, w, h, gap: false, label: `${w} × ${h} mm, endless tape` });

// Each printer's rolls, the usual one first. `head` = the dots it can burn across the paper: the
// B1's 48 mm across the sticker's width, the P15's 12 mm across its height.
export const PRINTERS: Record<PrinterKind, { name: string; head: number; densities: { min: number; max: number; usual: number }; sizes: LabelSize[] }> = {
  b1: { name: "NIIMBOT B1", head: 384, densities: { min: 1, max: 5, usual: 3 }, sizes: [cut(50, 30), cut(40, 30), cut(40, 20), cut(50, 50)] },
  p15: { name: "Marklife P15", head: 96, densities: { min: 1, max: 3, usual: 2 }, sizes: [cut(50, 15), cut(40, 15), cut(30, 15), cut(40, 12), cut(30, 12), tape(40, 15)] },
};
export const PRINTER_KINDS = Object.keys(PRINTERS) as PrinterKind[];

// The dots a sticker of this size may use. Along the P15's tape a millimetre is left at each end:
// burning right up to the cut would run into the next label.
export function stickerDots(kind: PrinterKind, size: LabelSize): { w: number; h: number } {
  const w = size.w * DOTS_PER_MM;
  const h = size.h * DOTS_PER_MM;
  return kind === "p15" ? { w: w - 2 * DOTS_PER_MM, h: Math.min(h, PRINTERS.p15.head) } : { w: Math.min(w, PRINTERS.b1.head), h };
}

// Web Bluetooth: Chrome and Edge on a computer, Chrome on Android. No iPhone browser has it.
export const canPrintHere = () => typeof navigator !== "undefined" && "bluetooth" in navigator;

// The driver loads when a print window opens, so it's there before the tap: the browser's list of
// devices opens only straight from a tap.
export const loadPrinter = (kind: PrinterKind) => (kind === "b1" ? import("./b1") : import("./p15"));

// Opens the browser's list of devices and connects to the one picked. Null: closed without picking.
export async function connectPrinter(kind: PrinterKind): Promise<LabelPrinter | null> {
  const { connect } = await loadPrinter(kind);
  try {
    return await connect();
  } catch (err) {
    if (err instanceof DOMException && err.name === "NotFoundError" && /cancel|chooser/i.test(err.message)) return null;
    throw err;
  }
}
