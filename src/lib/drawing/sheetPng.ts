import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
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

const WIDTH = 1500; // px: 3.5 mm lettering comes out about 18 px high

export async function sheetPng(d: Drawing): Promise<Buffer> {
  const fontBuffers = await load();
  // Arimo has no arrow (the process line's "CNC → Lathe").
  const svg = drawingSvg(d).replaceAll("→", "&gt;");
  const r = new Resvg(svg, { fitTo: { mode: "width", value: WIDTH }, font: { fontBuffers, defaultFontFamily: "Arimo", sansSerifFamily: "Arimo" } });
  try {
    const image = r.render();
    const png = Buffer.from(image.asPng());
    image.free();
    return png;
  } finally {
    r.free();
  }
}
