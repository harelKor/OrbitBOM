// The local site on the loaded STEP system: `npm run step-site`. The stand-in for Onshape and file
// storage runs beside it and stops with it.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ENV, SITE_PORT } from "./settings.mjs";
import { startStandIn } from "./stand-in.mjs";

if (process.env.NODE_ENV === "production") throw new Error("The step site is for this computer only.");
await startStandIn();
const root = fileURLToPath(new URL("../../", import.meta.url));
const preload = new URL("./preload.mjs", import.meta.url).href;
const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(SITE_PORT)], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, ...ENV, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import=${preload}`.trim() },
});
next.on("exit", (code) => process.exit(code ?? 0));
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => next.kill());
