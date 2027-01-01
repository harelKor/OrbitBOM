// The Integration board (CAD page, Harel 2026-12-29): the team puts the whole robot together two or
// three times a day in CAD week, and the board says who updated since the last time, what each system
// weighs and what's still open on it. Pure: the numbers are read in lib/data/integration.ts.
import { weekDayTime } from "@/lib/dates";
import type { CheckLimits } from "@/lib/check/types";
import type { FrozenRef } from "@/lib/reviews/tree";

// What the board showed when it was saved, kept with that robot version (`robot_versions.numbers`): the
// next board says what changed since.
export type IntegrationNumbers = {
  v: 1;
  totalKg: number | null; // the newest Design check's, with the wiring; null when it was never run
  wiringKg?: number | null; // the wiring's part of it
  limitKg: number | null;
  checkAt: string | null; // when that check ran
  systems: Record<string, { kg: number | null; updatedAt: string | null; open: number }>;
};

export type SystemNumbers = {
  id: string;
  name: string;
  linked: boolean; // has a Final assembly in Onshape: only these are updated and drawn
  ref: FrozenRef | null; // the state its 3D is drawn at now
  updated: { at: string; by: string | null; label: string | null } | null; // Update CAD or Update BOM, the newer
  kg: number | null; // in the newest Design check
  budgetKg: number | null;
  leftOut: boolean; // the check's limits leave it out of the weight (the bumpers)
  open: number; // comments: Open and On it
  toCheck: number;
};

// A robot version to compare with: every system's state when it was made.
export type VersionBase = { id: string; name: string; at: string; entries: { owner: string; ref: FrozenRef }[] };

export type RobotNumbers = {
  systems: SystemNumbers[];
  robotOpen: number; // comments on the whole robot
  totalKg: number | null; // the newest Design check's, with the wiring
  wiringKg: number | null; // the wiring's part of it; null = none sent yet
  limits: Pick<CheckLimits, "weightKg" | "perimeterMm" | "heightMm">;
  // The newest Design check. `moved`: the 3D model changed since it ran, so its numbers are old.
  check: { at: string; by: string | null; moved: boolean; size: { lengthMm: number; widthMm: number; heightMm: number; perimeterMm: number } | null } | null;
  last: { id: string; name: string; at: string; by: string | null; numbers: IntegrationNumbers } | null; // the newest saved integration
  base: VersionBase | null; // what "What changed" compares with: that integration, else the newest robot version
  next: number; // the next robot version's number
};

export const integrationName = (seq: number, at: Date | string, zone?: string) => `R${seq} · ${weekDayTime(at, zone)}`;

// Not updated since the last saved integration. With none saved there's nothing to be late for.
export const isLate = (updated: { at: string } | null, last: { at: string } | null) => !!last && (!updated || updated.at <= last.at);

const kg = (n: number) => Math.round(n * 100) / 100;
export const kgOf = (g: number) => kg(g / 1000);

// Kilograms gained since the last integration, or null when either side wasn't weighed or nothing moved.
export function kgChange(now: number | null, was: number | null | undefined): number | null {
  if (now == null || was == null) return null;
  return kg(now - was) || null;
}

export const numbersOf = (r: RobotNumbers): IntegrationNumbers => ({
  v: 1,
  totalKg: r.totalKg,
  ...(r.wiringKg != null && { wiringKg: r.wiringKg }),
  limitKg: r.limits.weightKg ?? null,
  checkAt: r.check?.at ?? null,
  systems: Object.fromEntries(r.systems.filter((s) => s.linked).map((s) => [s.id, { kg: s.kg, updatedAt: s.updated?.at ?? null, open: s.open }])),
});

// What the newest check says is past the robot's limits.
export function overLimits(r: Pick<RobotNumbers, "totalKg" | "limits" | "check">): { weight: boolean; size: boolean } {
  const { weightKg, perimeterMm, heightMm } = r.limits;
  const size = r.check?.size;
  return {
    weight: !!weightKg && r.totalKg != null && r.totalKg > weightKg,
    size: !!size && ((!!perimeterMm && size.perimeterMm > perimeterMm) || (!!heightMm && size.heightMm > heightMm)),
  };
}

// The systems whose 3D is at another state now than in that version (one side only counts too).
export function movedSince(now: { owner: string; ref: FrozenRef }[], then: { owner: string; ref: FrozenRef }[]): string[] {
  const at = new Map(then.map((e) => [e.owner, `${e.ref.wvm}:${e.ref.wvmid}`]));
  const out = now.filter((e) => at.get(e.owner) !== `${e.ref.wvm}:${e.ref.wvmid}`).map((e) => e.owner);
  const here = new Set(now.map((e) => e.owner));
  return [...out, ...then.filter((e) => !here.has(e.owner)).map((e) => e.owner)];
}
