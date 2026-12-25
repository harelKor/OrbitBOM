import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { deflate as deflateCb } from "node:zlib";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { pdfOfPictures } from "@/lib/pdf";
import type { Drawing } from "./types";
import { drawingSvg } from "./svg";

// The sheet as a PNG drawn on the server, so Claude can look at a drawing it makes through the MCP
// tools (Harel, 2026-12-23). resvg is plain wasm: no binary to match the server's CPU. Arimo has
// Arial's letter widths, which the layout counts on. next.config.ts puts these files in the build.
const FILES = ["latin-400", "latin-700", "hebrew-400", "hebrew-700"];
const at = (...p: string[]) => join(process.cwd(), "node_modules", ...p);

let ready: Promise<Uint8Array[]> | null = null;
const load = () =>
  (ready ??= (async () => {
    const [wasm, ...fonts] = await Promise.all([
      readFile(at("@resvg", "resvg-wasm", "index_bg.wasm")),
      ...FILES.map((f) => readFile(at("@fontsource", "arimo", "files", `arimo-${f}-normal.woff2`))),
    ]);
    await initWasm(wasm);
    return fonts.map((f) => new Uint8Array(f));
  })().catch((err) => {
    ready = null;
    throw err;
  }));

const deflate = promisify(deflateCb);
const WIDTH = 1500; // px: 3.5 mm lettering comes out about 18 px high

async function render<T>(d: Drawing, width: number, read: (image: { width: number; height: number; pixels: Uint8Array; asPng: () => Uint8Array }) => T): Promise<T> {
  const fontBuffers = await load();
  // Arimo has no arrow (the process line's "CNC → Lathe").
  const svg = drawingSvg(d).replaceAll("→", "&gt;");
  const r = new Resvg(svg, { fitTo: { mode: "width", value: width }, font: { fontBuffers, defaultFontFamily: "Arimo", sansSerifFamily: "Arimo" } });
  try {
    const image = r.render();
    try {
      return read(image);
    } finally {
      image.free();
    }
  } finally {
    r.free();
  }
}

export const sheetPng = (d: Drawing): Promise<Buffer> => render(d, WIDTH, (image) => Buffer.from(image.asPng()));

const PRINT_WIDTH = 2480; // px: 212 dpi on A4 landscape
const pt = (mm: number) => Math.round((mm / 25.4) * 72 * 100) / 100;

// The sheet as a PDF, for a factory's pack. The browser makes the one a member downloads (download.ts).
export async function sheetPdf(d: Drawing): Promise<Uint8Array> {
  const { rgb, px } = await render(d, PRINT_WIDTH, (image) => {
    const { pixels, width, height } = image;
    const out = new Uint8Array(width * height * 3).fill(255);
    for (let i = 0, j = 0; i < pixels.length; i += 4, j += 3) {
      const white = 255 - pixels[i + 3]; // the colours come multiplied by their opacity
      out[j] = pixels[i] + white;
      out[j + 1] = pixels[i + 1] + white;
      out[j + 2] = pixels[i + 2] + white;
    }
    return { rgb: out, px: [width, height] as [number, number] };
  });
  return new Uint8Array(await pdfOfPictures([{ data: new Uint8Array(await deflate(rgb)), filter: "FlateDecode", px }], [pt(d.sheet.w), pt(d.sheet.h)]).arrayBuffer());
}
