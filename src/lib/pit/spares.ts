import type { ReleasedSnapshot } from "@/db/schema";
import { isDone, partStatusLabel, type StatusInput } from "@/lib/status";

// A part's spares on the Pit page (plan/pit-page.md): how many can be packed, and whether they are the
// same as what's on the robot. At DCMP 2026 spares arrived that didn't fit (Harel, 2026-12-24).
//
// Compared: the shape each was sent to fab at (`releasedSnapshot`), never what the BOM says now. A
// spare made after an Update BOM copies the new shape while the robot still has the old one, and a
// spare made before the robot's part was remade keeps the old one.

export type SparePart = StatusInput & { releasedSnapshot: ReleasedSnapshot | null };
type Snapshot = Pick<ReleasedSnapshot, "shapeSig" | "material" | "versionLabel">;

// "bought": a COTS part, the same item whenever it's bought. "none": no spare made yet.
export type SpareMatch = "same" | "different" | "unknown" | "bought" | "none";

export type SpareState = {
  need: number;
  ready: number; // made, not used, and not known to be a different version
  coming: { status: string; count: number }[]; // the ones still being made or bought
  match: SpareMatch;
  why: "material" | null; // "unknown" because only the material differs
  spare: string | null; // the version of the spare that doesn't match ("V10")
  robot: string | null; // and of the robot's part ("V14")
  remaking: boolean; // the robot's own part is being made again, so its version is the new one's
};

export function matchOf(robot: Snapshot | null, spare: Snapshot | null): Exclude<SpareMatch, "bought" | "none"> {
  if (!robot?.shapeSig || !spare?.shapeSig) return "unknown";
  if (robot.shapeSig !== spare.shapeSig) return "different";
  return (robot.material ?? null) === (spare.material ?? null) ? "same" : "unknown";
}

export function spareState(part: SparePart & { spareQty: number }, copies: readonly SparePart[]): SpareState {
  const bought = part.classification === "cots";
  const left = copies
    .map((c) => ({ copy: c, count: Math.max(c.quantity - Math.max(c.inRobot ?? 0, 0), 0), match: bought ? ("bought" as const) : matchOf(part.releasedSnapshot, c.releasedSnapshot) }))
    .filter((c) => c.count > 0);
  // The worst one speaks for the line.
  const worst = left.find((c) => c.match === "different") ?? left.find((c) => c.match === "unknown") ?? left[0];
  const coming = new Map<string, number>();
  for (const c of left) if (!isDone(c.copy)) coming.set(partStatusLabel(c.copy), (coming.get(partStatusLabel(c.copy)) ?? 0) + c.count);
  const sameShape = !!worst && worst.match === "unknown" && !!worst.copy.releasedSnapshot?.shapeSig && worst.copy.releasedSnapshot.shapeSig === part.releasedSnapshot?.shapeSig;
  return {
    need: part.spareQty,
    ready: left.reduce((n, c) => n + (isDone(c.copy) && c.match !== "different" ? c.count : 0), 0),
    coming: [...coming].map(([status, count]) => ({ status, count })),
    match: worst?.match ?? "none",
    why: sameShape ? "material" : null,
    spare: worst?.copy.releasedSnapshot?.versionLabel ?? null,
    robot: part.releasedSnapshot?.versionLabel ?? null,
    remaking: !bought && !!part.releasedSnapshot && !isDone(part),
  };
}
