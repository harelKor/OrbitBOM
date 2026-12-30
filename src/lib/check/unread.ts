import { findingId, type DesignFinding } from "./types";

// Holes, screws, plates and printed parts are read from each mesh's topology, worked out in the
// viewer's workers after the meshes arrive. A part whose topology wasn't there when the check ran
// has no holes and no plate outline to look at, so those checks found nothing on it because they
// couldn't look, not because it's fine: the run says so, and the saved run with it. Pure.
export function unreadFinding(parts: { key: string; name: string; read: boolean }[]): DesignFinding | null {
  const names = new Map<string, string>();
  for (const p of parts) if (!p.read && !names.has(p.key)) names.set(p.key, p.name);
  if (!names.size) return null;
  const keys = [...names.keys()];
  const n = keys.length;
  return {
    id: findingId("unread", keys),
    kind: "unread",
    keys,
    names: [...names.values()],
    text: n === 1 ? `1 part's holes couldn't be read in time: screws, holes, plates and printed parts weren't checked on it. Run the check again once the 3D model has finished loading.` : `${n} parts' holes couldn't be read in time: screws, holes, plates and printed parts weren't checked on them. Run the check again once the 3D model has finished loading.`,
    at: null,
    level: "warn",
    copies: 1,
  };
}
