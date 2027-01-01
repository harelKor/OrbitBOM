import type { Place } from "@/lib/panel/bridge";
import { isBroken, type DocLinks, type Link, type PartChange } from "@/lib/panel/links";
import { readChanges, type Call, type Result } from "@/lib/panel/linksRun";
import type { Live, LiveRow } from "@/lib/panel/live";
import type { Source } from "./useLinks";

// What an update of a source brings to this document. `tabs`: where the part is taken; none: it isn't taken here.
export type Change = PartChange & { srcEid: string; tabs: string[] };

// `unread`: tabs of the source that couldn't be compared (a whole assembly, or one that's gone).
export async function changesOf(call: Call, s: Source, links: Link[]): Promise<{ changes: Change[]; unread: number }> {
  const to = s.at.newest!.id;
  const from = [...new Map(links.map((l) => [`${l.srcEid}:${l.vid}`, l])).values()];
  const lists = await Promise.all(from.map((l) => readChanges(call, s.did, l.srcEid, l.vid!, to).then((list) => ({ l, list })).catch(() => null)));
  const out = new Map<string, Change>();
  for (const x of lists) {
    if (!x) continue;
    const taking = links.filter((l) => l.srcEid === x.l.srcEid && l.vid === x.l.vid);
    for (const c of x.list) {
      const key = `${x.l.srcEid}:${c.newId ?? `gone ${c.oldId}`}`;
      const tabs = c.oldId ? taking.filter((l) => l.ids.includes(c.oldId!)).map((l) => l.tab) : [];
      const had = out.get(key);
      // Two tabs on two versions: the same part may have changed for one of them only.
      out.set(key, { ...c, srcEid: x.l.srcEid, tabs: [...new Set([...(had?.tabs ?? []), ...tabs])] });
    }
  }
  return { changes: [...out.values()], unread: lists.filter((x) => !x).length };
}

// The BOM rows of this document's parts, by name: an update gives the parts new ids, and a Derive keeps their names.
export async function rowsByName(doc: DocLinks, place: Place | null): Promise<Map<string, LiveRow[]>> {
  const studios = doc.tabs.filter((t) => t.studio).map((t) => `${doc.did}:${t.eid}`);
  const res = await fetch("/api/panel/live", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ did: doc.did, wvm: "w", wvmid: doc.wid, eid: place?.eid ?? doc.tabs[0]?.eid, studios }) });
  if (!res.ok) throw new Error("OrbitParts didn't say which parts are being made.");
  const out = new Map<string, LiveRow[]>();
  for (const r of Object.values(((await res.json()) as Live).rows).flat()) for (const n of new Set([r.onshapeName, r.number, r.name])) if (n) out.set(n, [...(out.get(n) ?? []), r]);
  return out;
}
// A part the shop already has to do with: being made, made, ordered, or released.
export const startedRow = (rows: LiveRow[] | undefined) => rows?.find((r) => r.busy) ?? rows?.find((r) => r.color);
export const inTheShop = (r: LiveRow) =>
  r.busy?.kind === "making" ? `in ${r.busy.where} now${r.busy.n ? `, ${r.busy.n} made` : ""}` : r.busy?.kind === "made" ? `${r.busy.n} already made` : r.busy?.kind === "ordered" ? `${r.busy.n} on order` : r.status;

export const WHAT: Record<PartChange["what"], (c: PartChange) => string> = {
  shape: () => "new shape",
  moved: (c) => `moved ${c.mm} mm`,
  removed: () => "gone",
  added: () => "new",
  renamed: (c) => `was ${c.was}`,
  material: (c) => `was ${c.was}`,
};

// How an update ended, in lines: the first says whether anything broke.
export function told(r: Result, what: string): { tone: "ok" | "bad"; lines: string[] } {
  const bad = r.broke.filter(isBroken);
  const lines = [
    ...r.failed.map((f) => `${f.tab} wasn't updated: ${f.why}`),
    ...bad.flatMap((t) => [
      ...(t.errors.length ? [`${t.tab}: now in error: ${t.errors.join(", ")}`] : []),
      ...(t.lost.length ? [`${t.tab}: gone: ${t.lost.join(", ")}`] : t.after < t.before ? [`${t.tab}: ${t.before} parts before, ${t.after} now`] : []),
    ]),
    ...(r.unchecked.length ? [`Couldn't check ${r.unchecked.join(", ")}.`] : []),
  ];
  const head = `${what} in ${r.done.join(", ")}, ${Math.round(r.ms / 1000)} s.`;
  if (!r.done.length) return { tone: "bad", lines: ["Nothing was updated.", ...lines] };
  if (r.failed.length || bad.length) return { tone: "bad", lines: [`${head} Look at these:`, ...lines] };
  return { tone: "ok", lines: [`${head} Nothing broke.`, ...lines] };
}
