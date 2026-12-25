// How long a vendor usually takes (2026-12-25), from the team's own past orders: the middle of the
// days from In Route to arrived. The middle, so one parcel stuck in customs doesn't move it.
export type PastOrder = { vendor: string | null; inRouteAt: Date | string | null; arrivedAt: Date | string | null };

const DAY_MS = 86_400_000;

export function usualDays(orders: PastOrder[]): Record<string, number> {
  const took = new Map<string, number[]>();
  for (const o of orders) {
    const vendor = o.vendor?.trim();
    if (!vendor || !o.inRouteAt || !o.arrivedAt) continue;
    const days = (new Date(o.arrivedAt).getTime() - new Date(o.inRouteAt).getTime()) / DAY_MS;
    // Marked both ways on one day: the order was typed in when it came, so it says nothing.
    if (days < 0.5) continue;
    took.set(vendor, [...(took.get(vendor) ?? []), days]);
  }
  const out: Record<string, number> = {};
  for (const [vendor, list] of took) {
    const sorted = list.sort((a, b) => a - b);
    out[vendor] = Math.max(1, Math.round((sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2));
  }
  return out;
}
