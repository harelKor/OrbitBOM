import { branchRobotLabel } from "@/config/robotKinds";

// Robot B and Robot A share their CAD documents as Onshape branches, so every action on them and
// its result names the robot it's for (Harel, 2026-12-16; plan/onshape-branches.md fix 8).
// Projects and practice robots show nothing extra: these give null (or the plain text) for them.
// Client-safe: no database.

// "Robot B · Intake" (or "Robot B" alone), null off the branch robots.
export function robotScope(kind: string | null | undefined, ...names: (string | null | undefined)[]): string | null {
  const robot = branchRobotLabel(kind);
  return robot ? [robot, ...names.filter((n): n is string => !!n)].join(" · ") : null;
}

// A window or button title with the robot after the action: "Update BOM · Robot B · Intake".
export const scopedTitle = (title: string, scope: string | null | undefined) => (scope ? `${title} · ${scope}` : title);

// A message that leads with the robot: "Robot B · Intake: Committed as V3 …". Never twice.
export const scopedMessage = (text: string, scope: string | null | undefined) => (scope && !text.startsWith(`${scope}:`) ? `${scope}: ${text}` : text);
