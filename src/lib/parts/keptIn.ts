// Where a made part is kept in the shop (Harel, 2026-12-26), set on Shop Fab's To organise:
// the P-P box, the Machining Box (cut, waiting for its next machine), its system's QA Drawer or its
// system's Drawer. Each status has one right place; a part that isn't in it waits in To organise.
import { COTS_PROCESS, areaOfMachine } from "@/config/machines";
import { RELEASED_LATER } from "@/config/statuses";
import { computeStatus, isDone, isInRobot, processesOf, stageOf, type StatusInput } from "@/lib/status";

export const KEPT_IN = ["pp", "drawer", "qa", "machining"] as const;
export type KeptIn = (typeof KEPT_IN)[number];

export const KEPT_IN_COLOR: Record<KeptIn, string> = { pp: "#a855f7", drawer: "#16a34a", qa: "#f59e0b", machining: "#2563eb" };
export const keptInLabel = (k: KeptIn, system: string) => (k === "pp" ? "P-P Box" : k === "machining" ? "Machining Box" : k === "qa" ? `${system} QA Drawer` : `${system} Drawer`);

// The place a part belongs in now; null while it's on a machine, not made yet, bought, made outside
// the shop, or already at assembly or in the robot.
export function homeOf(p: StatusInput & { assemblySentAt?: Date | string | null }): KeptIn | null {
  if (p.classification === "cots" || p.assemblySentAt || isInRobot(p)) return null;
  if (!processesOf(p).some((x) => x.machine && x.machine !== COTS_PROCESS && !areaOfMachine(x.machine))) return null;
  const status = computeStatus(p);
  if (status === "Post Processing") return "pp";
  if (status === "Ready for QA") return "qa";
  if (isDone(p)) return "drawer";
  return (status === RELEASED_LATER || status === "Gcoded") && stageOf(p).index > 0 ? "machining" : null;
}

// Parts that were on the shelf before To organise existed aren't asked about.
const SINCE = Date.parse("2026-12-26T00:00:00+02:00");
export type Organised = StatusInput & { keptIn?: string | null; assemblySentAt?: Date | string | null; fabFinishedAt?: Date | string | null };
// "todo": not where it belongs. "away": it is. null: not one of To organise's parts.
export function organiseState(p: Organised): "todo" | "away" | null {
  const home = homeOf(p);
  if (!home) return null;
  if (p.keptIn === home) return "away";
  return p.keptIn || home !== "drawer" || (p.fabFinishedAt && new Date(p.fabFinishedAt).getTime() >= SINCE) ? "todo" : null;
}
