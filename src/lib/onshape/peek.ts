import "server-only";

// What the update popup's "See exact count" read from Onshape (update cost, Harel 2026-12-19), kept
// in this server's memory for a few minutes so the update it leads to doesn't ask Onshape again.
// Only answers about a fixed state go here (a BOM at one microversion or version, a plan read at
// one microversion), so a kept answer is never out of date; the update still reads the document's
// current microversion first and only uses what was kept for that same one. One server process
// (the VM), so memory is enough; a restart only costs the calls again.

const TTL_MS = 10 * 60_000;
const MAX = 40;
const kept = new Map<string, { at: number; value: unknown }>();

export function keepPeek(key: string, value: unknown) {
  const now = Date.now();
  for (const [k, v] of kept) if (now - v.at > TTL_MS) kept.delete(k);
  while (kept.size >= MAX) kept.delete(kept.keys().next().value!);
  kept.set(key, { at: now, value });
}

// The kept answer, taken out (each is used once).
export function takePeek<T>(key: string): T | undefined {
  const v = kept.get(key);
  if (!v) return undefined;
  kept.delete(key);
  return Date.now() - v.at > TTL_MS ? undefined : (v.value as T);
}
