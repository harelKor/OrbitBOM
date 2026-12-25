import { ImageEncoder, LabelType, NiimbotBluetoothClient, PageColorType, type ImageSource } from "@mmote/niimbluelib";
import { dot, type Bitmap } from "@/lib/stickers/bitmap";
import type { LabelPrinter } from "./types";

// The NIIMBOT B1 through niimbluelib (MIT), which knows its print sequence (plan/part-stickers.md §4).

const B1_IDS = [4096, 4098]; // B1 and B1 SE: 203 dpi. The B1 Pro (4097) is 300 dpi, so its stickers come out small.

const sourceOf = (b: Bitmap): ImageSource => ({ width: b.w, height: b.h, getPixelColor: (x, y) => (dot(b, x, y) ? 0x000000 : 0xffffff) });
// The sticker as the printer takes it: rows from the top, black dots only.
export const b1Image = (b: Bitmap) => ImageEncoder.encode(sourceOf(b), PageColorType.SingleColor, "top");

export async function connect(): Promise<LabelPrinter> {
  const client = new NiimbotBluetoothClient();
  const gone: (() => void)[] = [];
  client.on("disconnect", () => gone.forEach((run) => run()));
  const { deviceName } = await client.connect();
  const info = client.getPrinterInfo();
  const model = client.getModelMetadata()?.model ?? deviceName ?? "NIIMBOT";
  const known = info.modelId !== undefined && B1_IDS.includes(info.modelId);
  return {
    kind: "b1",
    info: {
      model: model.replace(/_/g, " "),
      battery: info.batteryPercents ?? null,
      details: [`model id ${info.modelId ?? "?"}`, `firmware ${info.softwareVersion ?? "?"}`, ...(known ? [] : ["not a B1: the size may come out wrong"])],
    },
    connected: () => client.isConnected(),
    async print(sticker, { copies, size, density = 3 }) {
      const task = client.protocol.newPrintTask("B1", { totalPages: copies, density, labelType: size.gap ? LabelType.WithGaps : LabelType.Continuous, statusTimeoutMs: 8000 });
      try {
        await task.printInit();
        await task.printPage(b1Image(sticker), copies);
        await task.waitForFinished();
      } finally {
        // Also after a failure, or the printer stays in its print and refuses the next one.
        if (client.isConnected()) await task.printEnd().catch(() => false);
      }
    },
    disconnect: () => client.disconnect(),
    onDisconnect: (run) => gone.push(run),
  };
}
