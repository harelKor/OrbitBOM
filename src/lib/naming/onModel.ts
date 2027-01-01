// Naming on Onshape's own model (app/onshape/panel/names, 2027-01-01): which part of the open tab each BOM part
// is, and writing the names from the member's own Onshape page. That way they cost none of the team's yearly
// calls, and Onshape takes a whole Part Studio's names in one request: 20 names in about a second, where one
// request a part took nine (tried 2027-01-01). Pure: the page hands in how to ask Onshape.
import { order, type Graph } from "./suggest";

type V3 = readonly number[];

// "Side plate <2>", a copy's name in an assembly, without its count.
export const plainName = (name: string) => name.replace(/ <\d+>$/, "").trim();
// A part's key is "document:tab:part".
export const studioOf = (key: string) => key.slice(0, key.lastIndexOf(":"));
export const partIdOf = (key: string) => key.slice(key.lastIndexOf(":") + 1);

// ── Which part is which ──
// `names`: what Onshape may call it: the BOM's name, the one OrbitParts last wrote, the one it has here.
export type BomName = { id: string; key: string | null; names: (string | null | undefined)[] };
// `said`: Onshape's name for it when it's none of ours (somebody renamed it there).
export type Match = { key: string; said: string | null };

// `open`: the tab's parts, key → name. A part keeps its key, except when an update of its Derive gave every part
// of a Part Studio a new one (names stay): then it's found by its name in the same Part Studio, when only one
// part there has it. Two parts of one name can't be told apart, so neither is taken.
export function matchParts(bom: BomName[], open: ReadonlyMap<string, string>): Map<string, Match> {
  const out = new Map<string, Match>();
  const taken = new Set<string>();
  const left: BomName[] = [];
  const calls = (p: BomName, name: string) => p.names.some((n) => !!n && n.trim() === name);
  const take = (p: BomName, key: string, said: string | null) => {
    out.set(p.id, { key, said });
    taken.add(key);
  };
  for (const p of bom) {
    const name = p.key ? open.get(p.key) : undefined;
    if (p.key && name !== undefined && calls(p, name)) take(p, p.key, null);
    else left.push(p);
  }
  const byName = new Map<string, string[]>();
  for (const [key, name] of open) if (!taken.has(key)) byName.set(`${studioOf(key)} ${name}`, [...(byName.get(`${studioOf(key)} ${name}`) ?? []), key]);
  const found = left.map((p) => ({ p, keys: p.key ? [...new Set(p.names.flatMap((n) => (n ? (byName.get(`${studioOf(p.key!)} ${n.trim()}`) ?? []) : [])))] : [] }));
  const asked = new Map<string, number>();
  for (const f of found) for (const k of f.keys) asked.set(k, (asked.get(k) ?? 0) + 1);
  for (const { p, keys } of found) if (keys.length === 1 && asked.get(keys[0]) === 1) take(p, keys[0], null);
  for (const { p, keys } of found) if (!keys.length && p.key && open.has(p.key) && !taken.has(p.key)) take(p, p.key, open.get(p.key)!);
  return out;
}

// Parts boxed together, in the order Suggest numbers a group's: the biggest first, then always the one nearest to
// those already numbered. `boxOf`: its middle and size; parts without one go last, as they came.
export function pickedOrder(ids: string[], boxOf: (id: string) => { c: V3; size: number } | null): string[] {
  const placed = ids.filter((id) => boxOf(id));
  const near: Graph = new Map(placed.map((a) => [a, new Map(placed.filter((b) => b !== a).map((b) => [b, 1 / (1 + Math.hypot(...boxOf(a)!.c.map((x, i) => x - boxOf(b)!.c[i])))]))]));
  return [...order(placed, near, (id) => boxOf(id)!.size), ...ids.filter((id) => !boxOf(id))];
}

// ── Writing names ──
// `expected`: what Onshape may call it now. Anything else is somebody's rename, and is asked about first.
export type Want = { id: string; key: string; to: string; expected: string[] };
export type Written = Want & { was: string };
export type Outcome = { written: Written[]; same: Want[]; other: (Want & { now: string })[]; failed: { want: Want; why: string }[] };
type Item = { partId?: string; href?: string; isFlattenedBody?: boolean; properties?: { name?: string; propertyId?: string; value?: unknown }[] };
type Page = { items?: Item[]; next?: string | null };
type Reply = { items?: { href?: string; status?: string; errorMessage?: string | null; properties?: { status?: string; errorMessage?: string }[] }[] };
export type Call = (method: "GET" | "POST", path: string, data?: unknown) => Promise<unknown>;

const AT_ONCE = 25;
const WAITS = [3000, 10_000, 30_000];
const isBusy = (e: unknown) => /\b429\b|too many requests|rate limit/i.test(e instanceof Error ? e.message : "");
const why = (e: unknown) => (e instanceof Error ? e.message : "Onshape didn't answer.");

// Writes `wants` in the open workspace, a Part Studio at a time. `on.part`: each part as it's settled, `on.written`:
// those Onshape took, so OrbitParts hears of them even when the window is closed half way.
export async function writeNames(call: Call, at: { did: string; wid: string }, wants: Want[], on: { done?: (n: number) => void; written?: (list: Written[]) => Promise<void> | void } = {}, wait: (ms: number) => Promise<unknown> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<Outcome> {
  const out: Outcome = { written: [], same: [], other: [], failed: [] };
  const ask = async (method: "GET" | "POST", path: string, data?: unknown) => {
    for (let t = 0; ; t++) {
      try {
        return await call(method, path, data);
      } catch (e) {
        if (!isBusy(e) || t === WAITS.length) throw e;
        await wait(WAITS[t]);
      }
    }
  };
  const tell = () => on.done?.(out.written.length + out.same.length + out.other.length + out.failed.length);
  const studios = new Map<string, Want[]>();
  for (const w of wants) studios.set(studioOf(w.key), [...(studios.get(studioOf(w.key)) ?? []), w]);
  for (const [studio, list] of studios) {
    const [did, eid] = studio.split(":");
    if (did !== at.did) {
      out.failed.push(...list.map((want) => ({ want, why: "It's in another Onshape document." })));
      tell();
      continue;
    }
    const path = `/metadata/d/${did}/w/${at.wid}/e/${eid}/p`;
    const read = async () => {
      const all = new Map<string, { href: string; prop: string; name: string }>();
      for (let next: string | null = path; next; ) {
        const page = (await ask("GET", next)) as Page;
        for (const i of page.items ?? []) {
          const p = i.properties?.find((x) => x.name === "Name");
          if (i.partId && i.href && p?.propertyId && !i.isFlattenedBody) all.set(i.partId, { href: i.href, prop: p.propertyId, name: String(p.value ?? "") });
        }
        next = page.next?.match(/\/api(?:\/v\d+)?(\/metadata\/.*)$/)?.[1] ?? null;
      }
      return all;
    };
    try {
      const now = await read();
      const go: Written[] = [];
      for (const w of list) {
        const here = now.get(partIdOf(w.key));
        if (!here) out.failed.push({ want: w, why: "Onshape doesn't have this part any more." });
        else if (here.name === w.to) out.same.push(w);
        else if (w.expected.includes(here.name)) go.push({ ...w, was: here.name });
        else out.other.push({ ...w, now: here.name });
      }
      tell();
      if (out.same.length) await on.written?.(out.same.filter((w) => list.includes(w)).map((w) => ({ ...w, was: w.to })));
      for (let i = 0; i < go.length; i += AT_ONCE) {
        const some = go.slice(i, i + AT_ONCE);
        const said = new Map<string, string | null>(); // part → why not, null when it took it
        try {
          const reply = (await ask("POST", path, {
            items: some.map((w) => ((h) => ({ jsonType: "metadata-part", partId: partIdOf(w.key), href: h.href, properties: [{ propertyId: h.prop, value: w.to }] }))(now.get(partIdOf(w.key))!)),
          })) as Reply;
          for (const r of reply.items ?? []) {
            const id = r.href?.match(/\/p\/([^/?]+)/)?.[1];
            const ok = r.status === "SUCCEEDED" || r.status === "NOTHING_TO_UPDATE";
            if (id) said.set(decodeURIComponent(id), ok ? null : (r.errorMessage || r.properties?.find((p) => p.errorMessage)?.errorMessage || "Onshape didn't take this name."));
          }
        } catch (e) {
          // It may have been written all the same (a lost answer): what Onshape has now says.
          const after = await read().catch(() => null);
          for (const w of some) said.set(partIdOf(w.key), after?.get(partIdOf(w.key))?.name === w.to ? null : why(e));
        }
        const took = some.filter((w) => said.get(partIdOf(w.key)) === null);
        out.written.push(...took);
        for (const w of some) if (!took.includes(w)) out.failed.push({ want: { id: w.id, key: w.key, to: w.to, expected: w.expected }, why: said.get(partIdOf(w.key)) ?? "Onshape didn't say whether it took this name." });
        tell();
        if (took.length) await on.written?.(took);
      }
    } catch (e) {
      const settled = new Set([...out.written, ...out.same, ...out.other, ...out.failed.map((f) => f.want)].map((w) => w.id));
      out.failed.push(...list.filter((w) => !settled.has(w.id)).map((want) => ({ want, why: why(e) })));
      tell();
    }
  }
  return out;
}
