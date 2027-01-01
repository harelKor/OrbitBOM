import { readFile } from "node:fs/promises";
import { notFound } from "next/navigation";
import { Wiring } from "@/components/wiring/Wiring";
import { wiringData } from "@/lib/wiring/schema";
import type { WiringData } from "@/lib/wiring/types";

// The Wiring page on a wiring the tool just built, before it's sent (development only; nothing is saved):
// /dev/wiring?robot=<the folder in cad-work>. Needs its `site/` folder (the tool's engine/build.mjs).
export default async function DevWiring({ searchParams }: { searchParams: Promise<{ robot?: string; role?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { robot = "blitzer-check", role } = await searchParams;
  if (!/^[\w-]+$/.test(robot)) notFound();
  const text = await readFile(`cad-work/${robot}/site/wires.json`, "utf8").catch(() => null);
  if (!text) return <p className="p-6">No cad-work/{robot}/site/wires.json here.</p>;
  const data = wiringData.parse(JSON.parse(text)) as WiringData;
  const version = { id: "dev", seq: 1, note: "First wiring", aiName: null, by: null, at: "2027-01-01T10:00:00Z", shown: true };
  return (
    <main className="min-h-dvh bg-ink p-4 text-fg md:p-6" style={{ "--topbar-h": "0px" } as React.CSSProperties}>
      <Wiring robotId={null} robotName={data.name} page={{ version, data, typed: {}, ticks: {}, moved: [], versions: [] }} source={{ lines: `/dev/wiring/file/${robot}`, id: null }} robot={{ cadG: 46_200, limitKg: 52 }} can={{ tick: role !== "none", weigh: role !== "none", manage: role !== "none" }} me="Dana" />
    </main>
  );
}
