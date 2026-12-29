import { COTS_STATUSES } from "@/config/cots";
import { STATUSES, processStatusOf, statusText } from "@/config/statuses";
import { IN_ROBOT, computeStatus, isInRobot, stageOf, type StatusInput } from "@/lib/status";

// find_parts' status filter. A name that isn't a status used to find nothing, which read as "no such
// parts"; now it's said. Pure, so it's tested without a database.
export const STATUS_NAMES: string[] = [...new Set([...STATUSES, ...COTS_STATUSES].map((s) => s.name)), IN_ROBOT];

// The parts at a status, by its name in list_statuses, the shorter one the site shows ("Ready QA"),
// "In Robot", or a numbered one ("Released P3"); null for anything else.
export function statusFilter(name: string): ((p: StatusInput) => boolean) | null {
  const wanted = name.trim().replace(/\s+/g, " ").toLowerCase();
  const status = STATUS_NAMES.find((s) => s.toLowerCase() === wanted || statusText(s).toLowerCase() === wanted);
  if (status === IN_ROBOT) return isInRobot;
  if (status) return (p) => computeStatus(p) === status;
  const numbered = processStatusOf(wanted.replace(/^released p/, "Released P").replace(/^in process /, "In Process "));
  return numbered && ((p) => computeStatus(p) === numbered.group && stageOf(p).index + 1 === numbered.n);
}
