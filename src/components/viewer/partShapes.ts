// The robots' shapes for Scan's mat (lib/scan/shape.ts), read off the kept 3D model's own meshes: how each part can lie
// on a table, how big it looks, and a light copy of its mesh. Done once per shape for the whole team, in the
// background of a CAD member's computer after it has drawn the part pictures (pictures.ts); the robots from before are
// caught up the same way. About a tenth of a second a shape, in a worker. No Onshape calls.
import { scanBusy } from "@/components/scan/busy";
import { createMatEye, type MatEye } from "@/components/scan/matEye";
import type { ShapesJob } from "@/lib/data/partShapes";
import { meshRev } from "@/lib/model/meshRev";
import type { PackedShape } from "@/lib/scan/matTalk";
import { shapeOf } from "@/lib/scan/parts";
import { studioFiles } from "./pictures";

const SEND_AT = 8;
const START_MS = 15_000; // the page's own work first
const REST = 60; // ms between shapes, so the page stays quick

// A computer, not a phone on its battery.
const fitForIt = () => window.top === window.self && matchMedia("(pointer: fine)").matches && !(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const idle = () => new Promise<void>((r) => (typeof requestIdleCallback === "function" ? requestIdleCallback(() => r(), { timeout: 4000 }) : setTimeout(r, 200)));

let running = false;
const unreadable = new Set<string>(); // shapes that couldn't be read: not tried again this visit

// Reads what's missing, `robotId`'s shapes first, then the other robots'. Never throws, never in a hurry.
export async function fillPartShapes(robotId: string): Promise<void> {
  if (running || !fitForIt()) return;
  running = true;
  let eye: MatEye | null = null;
  try {
    await wait(START_MS);
    const skip: string[] = [];
    for (;;) {
      const q = new URLSearchParams({ robot: robotId, skip: skip.join(",") });
      const res = await fetch(`/api/parts/shapes/todo?${q}`);
      if (!res.ok) return;
      const job = (await res.json()) as ShapesJob | null;
      if (!job) return; // all read
      job.parts = job.parts.filter((p) => !unreadable.has(p.shape));
      if (job.parts.length && !(await readShapes(job, (eye ??= createMatEye())))) return;
      skip.push(job.robotId); // what couldn't be read of it waits for another visit
    }
  } catch (err) {
    console.warn("Reading shapes for Scan stopped", err);
  } finally {
    running = false;
    eye?.stop();
  }
}

// False: the worker or the connection gave up.
async function readShapes(job: ShapesJob, eye: MatEye): Promise<boolean> {
  const files = studioFiles(job);
  let batch: ({ shape: string } & PackedShape)[] = [];
  const flush = async () => {
    if (!batch.length) return true;
    const shapes = batch;
    batch = [];
    const r = await fetch("/api/parts/shapes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ shapes }) }).catch(() => null);
    return !!r?.ok;
  };
  for (const part of job.parts) {
    while (document.hidden || scanBusy()) await wait(1000);
    await idle();
    const file = await files(part.s).catch(() => null);
    if (!file) continue;
    const meshes = file.get(part.partId);
    // The picture is of an older mesh: its new name comes with its new picture.
    const read = meshes && shapeOf(await meshRev(meshes)) === part.shape ? await eye.read(meshes.map(({ positions, indices }) => ({ positions, indices }))) : null;
    if (read === "stopped") return (await flush(), false);
    if (!read) {
      unreadable.add(part.shape);
      continue;
    }
    batch.push({ shape: part.shape, ...read });
    if (batch.length >= SEND_AT && !(await flush())) return false;
    await wait(REST);
  }
  return flush();
}
