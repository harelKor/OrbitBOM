import { readFileSync } from "node:fs";
import { join } from "node:path";
import { zip } from "@/lib/zip";

// The extension as members load it into Chrome: made once at build time from extension/, so the download is always the
// copy this version of the site works with. No folder inside: Windows makes one when it unzips, and a folder in a folder
// is where Chrome says "Manifest file is missing".
export const dynamic = "force-static";

export function GET() {
  const files = ["manifest.json", "onshape.js", "ui.js"].map((f): [string, string] => [f, readFileSync(join(process.cwd(), "extension", f), "utf8")]);
  return new Response(new Uint8Array(zip(files)), { headers: { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="OrbitParts-extension.zip"' } });
}
