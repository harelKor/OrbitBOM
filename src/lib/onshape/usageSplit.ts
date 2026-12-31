// Profile's "Where this month's Onshape calls went" (Harel, 2026-12-31): onshape_usage_by's rows for
// the month, grouped into a few readable flows and by member. Pure, so the browser and tests share it.

// onshapeClient's `flow` names (the same words as the `onshape calls flow=…` log lines) → what
// Profile calls them. Several flows read as one line, so a phone shows a short list.
const FLOW_LABELS: Record<string, string> = {
  "check-bom": "Update BOM",
  "bom-release": "Update BOM",
  "update-cost-bom": "Update BOM",
  "refresh-bom": "Automatic BOM checks",
  "check-cad": "Update CAD",
  "commit-cad": "Update CAD",
  "check-basepart": "Update CAD",
  "commit-basepart": "Update CAD",
  "update-cost-cad": "Update CAD",
  "3d-model": "3D models",
  "version-model": "3D models",
  "part-model": "3D models",
  "part-data": "Part data",
  preview: "Previews",
  files: "Files and exports",
  "flat-pattern": "Files and exports",
  "exact-shape": "Files and exports",
  insert: "Insert",
  "insert-shelf": "Insert",
  "insert-update": "Insert",
  rename: "Renames",
  "geometry-sketches": "Sketches",
  drawing: "Drawings",
  layout: "Batch layouts",
  background: "Other automatic work",
};
export const OTHER_FLOW = "Other";
export const flowLabel = (flow: string): string => FLOW_LABELS[flow] ?? OTHER_FLOW;

// The first day (YYYY-MM-DD) of the UTC month `day` is in.
export const monthStart = (day: string): string => `${day.slice(0, 7)}-01`;

export type UsageByRow = { memberId: string; name: string | null; flow: string; calls: number };
export type MonthSplit = {
  total: number; // the team's calls this month (onshape_usage)
  flows: { label: string; calls: number }[];
  members: { id: string; name: string | null; calls: number; you: boolean }[];
  // Calls the split doesn't hold: those from before it was kept, or a split that failed to save.
  unsplit: number;
};

const byCalls = <T extends { calls: number }>(a: T, b: T) => b.calls - a.calls;

// `everyone`: admins see each member's calls; anyone else sees only their own line.
export function splitMonth(rows: UsageByRow[], total: number, viewer: { id: string; everyone: boolean }): MonthSplit {
  const flows = new Map<string, number>();
  const members = new Map<string, { id: string; name: string | null; calls: number; you: boolean }>();
  let split = 0;
  for (const r of rows) {
    if (r.calls <= 0) continue;
    split += r.calls;
    const label = flowLabel(r.flow);
    flows.set(label, (flows.get(label) ?? 0) + r.calls);
    const m = members.get(r.memberId) ?? { id: r.memberId, name: r.name, calls: 0, you: r.memberId === viewer.id };
    m.calls += r.calls;
    members.set(r.memberId, m);
  }
  const shown = [...members.values()].filter((m) => viewer.everyone || m.you);
  return {
    total,
    flows: [...flows].map(([label, calls]) => ({ label, calls })).sort(byCalls),
    members: shown.sort(byCalls),
    unsplit: Math.max(0, total - split),
  };
}
