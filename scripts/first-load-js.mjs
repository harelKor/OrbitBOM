// First-load JS per app route from a Next 16 (Turbopack) build, since `next build` no longer prints
// it: the root main files plus every chunk the route's layouts and page list in its client reference
// manifest, in KB raw and gzip (plan/phone-speed.md). After `npm run build`:
// node scripts/first-load-js.mjs . [out.json]   (prints route, gzip KB, raw KB, files)
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
const dir = path.resolve(process.argv[2]);
const next = path.join(dir, ".next");
const bm = JSON.parse(fs.readFileSync(path.join(next, "build-manifest.json"), "utf8"));
const root = bm.rootMainFiles || []; // polyfills are nomodule: modern phones skip them
const sizeCache = new Map();
function size(f) {
  if (!sizeCache.has(f)) {
    const p = path.join(next, f.replace(/^\/?_next\//, ""));
    const buf = fs.readFileSync(p);
    sizeCache.set(f, { raw: buf.length, gz: zlib.gzipSync(buf, { level: 9 }).length });
  }
  return sizeCache.get(f);
}
function walk(d, out = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name === "page_client-reference-manifest.js") out.push(p);
  }
  return out;
}
const rows = [];
for (const file of walk(path.join(next, "server", "app"))) {
  globalThis.__RSC_MANIFEST = {};
  eval(fs.readFileSync(file, "utf8"));
  for (const [route, m] of Object.entries(globalThis.__RSC_MANIFEST)) {
    const entries = m.entryJSFiles || {};
    const pageKey = Object.keys(entries).find((k) => k.endsWith(route.replace(/^\//, "")));
    const files = new Set(root);
    for (const [k, list] of Object.entries(entries)) {
      if (/\/(error|not-found|global-error|loading)$/.test(k)) continue;
      if (k.endsWith("/layout") || k === pageKey) list.forEach((f) => files.add(f));
    }
    let raw = 0, gz = 0;
    for (const f of files) { const s = size(f); raw += s.raw; gz += s.gz; }
    const shown = route.replace(/\/page$/, "").replace(/\/\([^)]+\)/g, "") || "/";
    rows.push({ route: shown, files: files.size, rawKB: Math.round(raw / 1024), gzKB: Math.round(gz / 1024) });
  }
}
rows.sort((a, b) => a.route.localeCompare(b.route));
if (process.argv[3]) fs.writeFileSync(process.argv[3], JSON.stringify(rows, null, 1));
for (const r of rows) console.log(`${r.route}\t${r.gzKB}\t${r.rawKB}\t${r.files}`);
