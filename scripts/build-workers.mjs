// Scan's background workers (`npm run worker`, before dev and build): each bundled into public/, with
// the runtime Scan's eye needs beside them. The models themselves (public/scan/*.onnx: DINOv2-small,
// Meta, Apache-2.0, as exported by huggingface.co/Xenova/dinov2-small; teeth-*.onnx: our own, taught on
// made-up pictures of gears, sprockets and pulleys) are in the repo.
import { copyFileSync, mkdirSync } from "node:fs";
import { build } from "esbuild";

const bundle = (from, to, format) => build({ entryPoints: [from], outfile: to, bundle: true, minify: true, format, logLevel: "warning" });

mkdirSync("public/scan", { recursive: true });
copyFileSync("node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm", "public/scan/ort.wasm");
await Promise.all([
  bundle("src/lib/recognize/teeth.worker.ts", "public/teeth-worker.js", "iife"),
  bundle("src/lib/recognize/codes.worker.ts", "public/scan/codes.js", "iife"),
  bundle("src/lib/recognize/find.worker.ts", "public/scan/find.js", "iife"),
  bundle("src/lib/recognize/eye.worker.ts", "public/scan/eye.js", "esm"),
  bundle("src/lib/recognize/tips.worker.ts", "public/scan/tips.js", "esm"),
]);
