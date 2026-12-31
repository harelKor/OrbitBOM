// Scan's background workers (`npm run worker`, before dev and build): each bundled into public/, with
// the runtime its tooth counter needs beside them. The counter's network (public/scan/teeth-*.onnx: our own,
// taught on made-up pictures of gears, sprockets and pulleys) is in the repo.
import { copyFileSync, mkdirSync } from "node:fs";
import { build } from "esbuild";

const bundle = (from, to, format) => build({ entryPoints: [from], outfile: to, bundle: true, minify: true, format, logLevel: "warning" });

mkdirSync("public/scan", { recursive: true });
copyFileSync("node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm", "public/scan/ort-cpu.wasm");
await Promise.all([
  bundle("src/lib/recognize/teeth.worker.ts", "public/teeth-worker.js", "iife"),
  bundle("src/lib/recognize/codes.worker.ts", "public/scan/codes.js", "iife"),
  bundle("src/lib/scan/mat.worker.ts", "public/scan/mat.js", "iife"),
  bundle("src/lib/recognize/tips.worker.ts", "public/scan/tips.js", "esm"),
]);
