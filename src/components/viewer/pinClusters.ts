// Comment tags that would sit on each other on screen (Wave 4, Harel 2026-12-31): one bubble leads,
// the others join it and it shows "+N". Pure, so it's tested without a 3D view.
export type Spot = { id: string; x: number; y: number; off: boolean };

// Each lead's id → its members (the lead first), for the spots on screen. `first`: ids that always lead
// a bubble of their own (the open comment, the one under the mouse), in that order.
export function clusterPins(spots: Spot[], size: { w: number; h: number }, first: (string | null)[] = []): Map<string, string[]> {
  const on = spots.filter((s) => !s.off);
  const leads = new Set(first.filter((id): id is string => !!id && on.some((s) => s.id === id)));
  const order = [...on.filter((s) => leads.has(s.id)).sort((a, b) => first.indexOf(a.id) - first.indexOf(b.id)), ...on.filter((s) => !leads.has(s.id))];
  const out = new Map<string, string[]>();
  const placed: Spot[] = [];
  for (const s of order) {
    const near = leads.has(s.id) ? undefined : placed.find((q) => Math.abs(q.x - s.x) < size.w && Math.abs(q.y - s.y) < size.h);
    if (near) out.get(near.id)!.push(s.id);
    else {
      placed.push(s);
      out.set(s.id, [s.id]);
    }
  }
  return out;
}
