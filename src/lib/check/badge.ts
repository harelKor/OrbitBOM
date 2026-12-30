import type { CheckLimits } from "./types";

// The Design check's header badge, pure. Green "OK" only when there is something to compare with,
// nothing is over it, and the run is of the 3D model on screen: a run older than the model (an
// Update CAD since) says so instead.

// Systems heavier than their weight budget.
export const overBudget = (bySystem: { systemId: string | null; g: number }[], budgets: CheckLimits["budgets"]) =>
  bySystem.filter((s) => s.systemId && budgets?.[s.systemId] != null && s.g / 1000 > budgets[s.systemId]).length;

// Whether anything is set to compare with: the robot's limits or a system's budget.
export const hasLimits = (limits: CheckLimits, onlySystem: string | null) =>
  onlySystem ? !!limits.budgets?.[onlySystem] : !!(limits.weightKg || limits.perimeterMm || limits.heightMm || Object.values(limits.budgets ?? {}).some((b) => b > 0));

export type Badge = { text: string; tone: "red" | "amber" | "green" };

// `stale`: true = the model changed since the run; null = the model isn't loaded yet, so it can't
// be told, and no green is shown.
export function checkBadge(issues: number, limitsSet: boolean, stale: boolean | null): Badge | null {
  if (stale) return { text: "Out of date", tone: "amber" };
  if (issues) return { text: `${issues} to look at`, tone: "red" };
  if (!limitsSet) return { text: "No limits set", tone: "amber" };
  return stale === null ? null : { text: "OK", tone: "green" };
}
