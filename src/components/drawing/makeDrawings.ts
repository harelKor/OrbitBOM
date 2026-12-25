import type { MakeSummary } from "@/lib/drawing/make";

// One system's drawings made (or made again), asking again while the server says some are left.
export async function makeSystemDrawings(systemId: string, partIds: string[]): Promise<{ made: Set<string>; skipped: Map<string, string> }> {
  const made = new Set<string>();
  const skipped = new Map<string, string>();
  let left = partIds;
  while (left.length) {
    const res = await fetch(`/api/systems/${systemId}/drawings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ partIds: left }),
    });
    const body = (await res.json()) as MakeSummary & { error?: string };
    if (!res.ok) throw new Error(body.error ?? "Couldn't make the drawings.");
    body.made.forEach((id) => made.add(id));
    body.skipped.forEach((s) => skipped.set(s.id, s.reason));
    if (body.left.length >= left.length) break; // no progress: stop rather than loop
    left = body.left;
  }
  return { made, skipped };
}
