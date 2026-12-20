// What a project is (Harel, 2026-12-13). "+ New project" picks one. Only Robot A, the competition
// robot, keeps spares; a Project has no systems of its own (its parts sit in one hidden system,
// lib/projects.ts). Prototypes (Harel, 2026-12-20) holds a season's prototypes: each one is a system
// standing on its own, and the entry's main assemblies (robots.prototype_mains) combine some of them
// into big prototypes.
export const ROBOT_KINDS = [
  { key: "robot_a", label: "Robot A" },
  { key: "robot_b", label: "Robot B" },
  { key: "project", label: "Project" },
  { key: "practice", label: "Practice" },
  { key: "prototypes", label: "Prototypes" },
] as const;

export type RobotKind = (typeof ROBOT_KINDS)[number]["key"];

export const isRobotKind = (v: unknown): v is RobotKind => ROBOT_KINDS.some((k) => k.key === v);
export const robotKindLabel = (v: string | null | undefined) => ROBOT_KINDS.find((k) => k.key === v)?.label ?? "Robot A";

// Robot B and Robot A share their CAD documents as Onshape branches (plan/onshape-branches.md,
// Harel 2026-12-16), so every action on them says which robot it's for, and the Onshape versions
// the app makes start with the robot: "ROBOT B - V3 BOM release". Null for projects and practice
// robots, which keep plain names.
export const branchRobotLabel = (kind: string | null | undefined): string | null => (kind === "robot_a" ? "Robot A" : kind === "robot_b" ? "Robot B" : null);
export const versionPrefix = (kind: string | null | undefined): string => {
  const label = branchRobotLabel(kind);
  return label ? `${label.toUpperCase()} - ` : "";
};

// Spares are Robot A's only (Harel, 2026-12-13).
export const hasSpares = (kind: string | null | undefined) => kind === "robot_a";
// A Project's parts are straight in it: no systems shown.
export const isProject = (kind: string | null | undefined) => kind === "project";
// A season's prototypes: its systems are the prototypes (Harel, 2026-12-20).
export const isPrototypes = (kind: string | null | undefined) => kind === "prototypes";
// Prototypes are quick and easy: no phases (Harel, 2026-12-20). Their dashboard is the FAB one.
export const hasPhases = (kind: string | null | undefined) => !isPrototypes(kind);

// The season's phase, set by an admin in the robot's settings (Harel, 2026-12-13). It changes the
// dashboard: CAD dims the manufacturing boxes; Assembly and Playing show the Assembly box in place
// of Factory Fab and 3D Printing (Playing is the same as Assembly for now).
export const ROBOT_PHASES = [
  { key: "cad", label: "CAD" },
  { key: "fab", label: "FAB" },
  { key: "assembly", label: "Assembly" },
  { key: "playing", label: "Playing" },
] as const;

export type RobotPhase = (typeof ROBOT_PHASES)[number]["key"];

export const isRobotPhase = (v: unknown): v is RobotPhase => ROBOT_PHASES.some((p) => p.key === v);
export const robotPhaseOf = (v: string | null | undefined): RobotPhase => (isRobotPhase(v) ? v : "fab");
// The phase the dashboard shows: a kind without phases is always in FAB.
export const shownPhase = (robot: { kind: string | null | undefined; phase: string | null | undefined }): RobotPhase => (hasPhases(robot.kind) ? robotPhaseOf(robot.phase) : "fab");
export const assemblyPhase = (v: string | null | undefined) => v === "assembly" || v === "playing";
