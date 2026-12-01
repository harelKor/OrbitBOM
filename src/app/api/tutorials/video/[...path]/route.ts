import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { imageUrl, storageConfigured } from "@/lib/storage/r2";

// A tutorial clip or its poster: /api/tutorials/video/<slug>/<n>.mp4 (or .jpg) → R2
// `tutorials/<slug>/<n>.mp4`, uploaded by `npm run tutorials:upload`. A redirect to a signed link
// that stays the same for hours (imageUrl), so the browser keeps the clip; the file itself never
// passes through the server. Signed-in people only, checked without a database read.
// Locally (no R2) it serves the freshly recorded file from scripts/tutorials/out/, so a clip can
// be watched in its page before it's uploaded.
const NAME = /^[a-z0-9-]+\/[a-z0-9-]+\.(mp4|jpg)$/;

export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const name = (await params).path.join("/");
  if (!NAME.test(name)) return new NextResponse("Not found", { status: 404 });
  if (!(await getUser())) return new NextResponse("Sign in first.", { status: 401 });
  if (storageConfigured()) {
    const url = await imageUrl(`tutorials/${name}`);
    if (url) return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "private, max-age=3600" } });
  }
  if (process.env.NODE_ENV !== "production") {
    const file = await readFile(path.join(process.cwd(), "scripts", "tutorials", "out", name)).catch(() => null);
    if (file) return new NextResponse(file, { headers: { "Content-Type": name.endsWith(".mp4") ? "video/mp4" : "image/jpeg", "Cache-Control": "no-store" } });
  }
  return new NextResponse("Not found", { status: 404 });
}
