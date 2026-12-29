// What the Integration board (CAD page, Harel 2026-12-29) showed when it was saved, kept with that robot
// version (`robot_versions.numbers`): the next board says what changed since. Pure.
export type IntegrationNumbers = {
  v: 1;
  totalKg: number | null; // the newest Design check's; null when it was never run
  limitKg: number | null;
  checkAt: string | null; // when that check ran
  systems: Record<string, { kg: number | null; updatedAt: string | null; open: number }>;
};
