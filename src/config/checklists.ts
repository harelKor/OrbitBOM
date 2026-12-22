// The release checklist (Harel, 2026-12-22), from the season CAD briefing and the system checklist
// (Orbit1690Claude/checklists.md). Ticked once per system's BOM version and kept with who ticked
// it (release_checks), so releasing one more part doesn't ask everything again. The part's own
// lines (machine, drawing, inventory item) are read from the parts, not ticked.
// `mentor`: checked together with a mentor or CAD lead. The ids are what's saved: don't reuse one.
export type ReleaseLine = { id: string; text: string; mentor?: boolean };
export type ReleaseGroup = { id: "system" | "robot" | "go"; title: string; lines: ReleaseLine[] };

export const RELEASE_GROUPS: ReleaseGroup[] = [
  {
    id: "system",
    title: "The system",
    lines: [
      { id: "fits", text: "Every tolerance and fit", mentor: true },
      { id: "distances", text: "Belt, chain and gear distances", mentor: true },
      { id: "ratios", text: "Gear ratios", mentor: true },
      { id: "features", text: "FeatureScript results and tooth profiles", mentor: true },
      { id: "derives", text: "Every Derive is updated, and no system head still plans to change a part" },
      { id: "weights", text: "Part weights are right, not only the material" },
      { id: "screws", text: "Screws are in the BOM" },
      { id: "bought", text: "Bought parts are ordered, in the drawer or in this release" },
    ],
  },
  {
    id: "robot",
    title: "The whole robot",
    lines: [
      { id: "integration", text: "Final integration with the full robot, every version up to date" },
      { id: "functions", text: "Every function tried on the field model", mentor: true },
      { id: "limits", text: "Inside the size and weight limits", mentor: true },
    ],
  },
  {
    id: "go",
    title: "Approval",
    lines: [
      { id: "bom", text: "CAD lead approved the full BOM" },
      { id: "production", text: "Mentor and CAD lead approved production" },
    ],
  },
];

export const RELEASE_LINE_IDS = RELEASE_GROUPS.flatMap((g) => g.lines.map((l) => l.id));

// A project or a prototype isn't part of a robot: no whole-robot lines.
export const releaseGroups = (robotKind: string | null | undefined) => RELEASE_GROUPS.filter((g) => g.id !== "robot" || (robotKind !== "project" && robotKind !== "prototypes"));
