import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";

// The sandbox's two files (development only): ?model=1 is the robot's, else the wires.
export async function GET(request: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (process.env.NODE_ENV === "production" || !/^[\w-]+$/.test(name)) return new NextResponse(null, { status: 404 });
  const site = `cad-work/${name}/site`;
  try {
    if (new URL(request.url).searchParams.has("model")) return new NextResponse(new Uint8Array(await readFile(`${site}/robot.bin`)), { headers: { "Content-Type": "application/octet-stream" } });
    const { wires, plugs, ties } = JSON.parse(await readFile(`${site}/wires.json`, "utf8"));
    return NextResponse.json({ lines: { wires, plugs, ties }, model: `/dev/wiring/file/${name}?model=1` });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}
