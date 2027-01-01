"use client";

import { useEffect, useMemo, useState } from "react";
import { HUB, hubOf, shortVersion, standing, type Link, type Version } from "@/lib/panel/links";
import { insertParts, partsOfDoc, readHistory, takenParts, type Shelf } from "@/lib/panel/linksRun";
import { Close } from "../live/Close";
import { destOf, DestPick, firstDest, type Chosen } from "./DestPick";
import type { Part } from "./part";
import { nameOf } from "./useLinks";

// Parts of the system's Basepart into one of its tabs (Harel, 2027-01-01). They go through one tab, From Basepart, so the
// whole system stands on one Basepart version; a system that already derives straight from it keeps its way.
type Base = { did: string; wid: string | null; name: string };

export function InsertBasepart({ b, call, links, run, busy, onClose }: Part & { onClose: () => void }) {
  const { doc, answer, sources } = links;
  const bases = useMemo<Base[]>(() => {
    const known = answer.sources.filter((k) => k.model === "basepart").map((k) => ({ did: k.did, wid: k.wid, name: nameOf(k, answer.here), mine: k.systemId === answer.here?.systemId, used: sources.some((s) => s.did === k.did) }));
    const other = sources.filter((s) => s.did !== doc.did && s.known?.model !== "final" && !known.some((k) => k.did === s.did) && s.links.some((l) => l.kind === "derive")).map((s) => ({ did: s.did, wid: null, name: s.name, mine: false, used: true }));
    const all = [...known, ...other].sort((x, y) => Number(y.mine) - Number(x.mine) || Number(y.used) - Number(x.used));
    return [...new Map(all.map((x) => [x.did, x])).values()]; // two systems may share one Basepart document
  }, [answer, doc.did, sources]);
  const [did, setDid] = useState(bases[0]?.did ?? "");
  const base = bases.find((x) => x.did === did) ?? bases[0];
  const hub = hubOf(doc);
  const derives = doc.links.filter((l) => l.kind === "derive" && l.did === base?.did && l.vid);
  const straight = derives.filter((l) => l.eid !== hub?.eid);
  const [through, setThrough] = useState(!!hub || !straight.length);
  const [chosen, setChosen] = useState<Chosen>(() => firstDest(doc, b.place?.eid));
  const [newest, setNewest] = useState<{ did: string; version: Version | null; versions: Version[] } | null>(null);
  const [list, setList] = useState<{ key: string; shelf: Shelf; taken: Map<string, string[]> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set()); // "tab:part"
  const [find, setFind] = useState("");
  const [free, setFree] = useState(false); // only the parts no tab has

  useEffect(() => {
    if (!base) return;
    let live = true;
    readHistory(call, base.did)
      .then((h) => live && setNewest({ did: base.did, version: standing(derives, h, base.wid).newest, versions: h.versions }))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `derives` is made each time; it moves with `doc`
  }, [call, base?.did, base?.wid, doc]);

  // One version for what goes in together: the one the Derive it joins already stands on.
  const on = (l: Link[]) => l[0]?.vid ?? null;
  const dest = "eid" in chosen ? chosen.eid : null;
  const now = newest?.did === base?.did ? newest : null;
  const vid = now && ((through ? on(derives.filter((l) => l.eid === hub?.eid)) : (on(straight.filter((l) => l.eid === dest)) ?? on(straight))) ?? now.version?.id ?? null);
  const version = now?.versions.find((v) => v.id === vid);
  const key = base && vid ? `${base.did}/${vid}` : null;

  useEffect(() => {
    if (!key) return;
    let live = true;
    const [d, v] = key.split("/");
    partsOfDoc(call, d, v)
      .then(async (shelf) => ({ key, shelf, taken: await takenParts(call, doc, d, v, shelf) }))
      .then((x) => live && setList(x))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [call, doc, key]);

  const shelf = list?.key === key ? list : null;
  const isFree = (eid: string, partId: string) => !shelf?.taken.get(`${eid}:${partId}`)?.length;
  const count = shelf ? shelf.shelf.reduce((n, t) => n + t.parts.filter((p) => isFree(t.eid, p.partId)).length, 0) : 0;
  const words = find.trim().toLowerCase();
  const shown = (shelf?.shelf ?? []).map((t) => ({ ...t, used: derives.some((l) => l.srcEid === t.eid), parts: t.parts.filter((p) => p.name.toLowerCase().includes(words) && (!free || isFree(t.eid, p.partId))) })).filter((t) => t.parts.length);
  const to = destOf(doc, chosen);

  const insert = () =>
    run(async (say) => {
      const picks = shelf!.shelf.map((t) => ({ eid: t.eid, tab: t.name, parts: t.parts.filter((p) => picked.has(`${t.eid}:${p.partId}`)) })).filter((t) => t.parts.length);
      const r = await insertParts(call, doc, { did: base!.did, vid: vid!, name: base!.name }, picks, to!, through, say);
      setPicked(new Set());
      setChosen({ eid: r.tab.eid });
      return r.missing.length ? { tone: "bad", lines: [`Inserted into ${r.tab.name}, but these aren't there:`, r.missing.join(", ")] } : { tone: "ok", lines: [`${picks.reduce((n, p) => n + p.parts.length, 0)} inserted into ${r.tab.name}.`] };
    });

  return (
    <div>
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <h2 className="min-w-0 flex-1 truncate font-semibold">
          Insert from <span translate="no">{base?.name ?? "Basepart"}</span> {version && <span translate="no">{shortVersion(version.name)}</span>}
        </h2>
        <Close onClose={onClose} />
      </div>
      {!base ? (
        <p className="p-3 text-muted">This system has no Basepart linked in OrbitParts.</p>
      ) : (
        <>
          <div className="space-y-2 border-b border-line p-3">
            {bases.length > 1 && (
              <select value={base.did} onChange={(e) => (setDid(e.target.value), setPicked(new Set()))} aria-label="Basepart" translate="no" className="input w-full">
                {bases.map((x) => (
                  <option key={x.did} value={x.did}>
                    {x.name}
                  </option>
                ))}
              </select>
            )}
            <DestPick doc={doc} value={chosen} onChange={setChosen} />
            {(straight.length > 0 || !hub) && (
              <label className="flex items-start gap-2 text-xs">
                <input type="checkbox" checked={through} onChange={(e) => (setThrough(e.target.checked), setPicked(new Set()))} className="mt-0.5" />
                <span>
                  Through one <b>{HUB}</b> tab, so the whole system stands on one version
                </span>
              </label>
            )}
            {now && version && now.version && version.id !== now.version.id && (
              <p className="text-xs text-warn">
                <span translate="no">{shortVersion(now.version.name)}</span> is out. These are <span translate="no">{shortVersion(version.name)}</span>&apos;s parts: update first to take the new ones.
              </p>
            )}
            <div className="flex items-center gap-2">
              <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search parts" aria-label="Search parts" dir="auto" className="input min-w-0 flex-1" />
              {shelf && count > 0 && (
                <button onClick={() => setFree((x) => !x)} aria-pressed={free} className={`btn min-h-9 shrink-0 text-xs active:scale-[0.98] ${free ? "border-accent text-accent" : ""}`} title="Basepart parts that aren't in any tab">
                  {count} in no tab
                </button>
              )}
            </div>
          </div>
          {error ? <p className="p-3 text-bad">{error}</p> : now && !now.version && !vid ? <p className="p-3 text-muted">The Basepart has no version yet. Send one from there first.</p> : !shelf && <p className="p-3 text-muted">Reading its parts…</p>}
          {shown.map((t) => (
            <details key={t.eid} open={t.used || !!words || free || shown.length === 1} className="border-b border-line">
              <summary className="cursor-pointer px-3 py-2 font-semibold">
                <span translate="no">{t.name}</span> <span className="font-normal text-muted tabular-nums">{t.parts.length}</span>
              </summary>
              <ul className="pb-2">
                {t.parts.map((p) => {
                  const k = `${t.eid}:${p.partId}`;
                  const into = shelf!.taken.get(k) ?? [];
                  return (
                    <li key={k}>
                      <label className={`flex min-h-8 items-center gap-2 px-3 text-xs hover:bg-raised pointer-coarse:min-h-10 ${into.length ? "opacity-50" : ""}`}>
                        <input
                          type="checkbox"
                          checked={picked.has(k)}
                          disabled={into.length > 0 || busy}
                          onChange={() =>
                            setPicked((s) => {
                              const n = new Set(s);
                              if (!n.delete(k)) n.add(k);
                              return n;
                            })
                          }
                        />
                        <span translate="no" dir="auto" className="min-w-0 flex-1 truncate">
                          {p.name}
                        </span>
                        {into.length > 0 && (
                          <span translate="no" className="max-w-32 shrink-0 truncate text-muted">
                            {into.join(", ")}
                          </span>
                        )}
                      </label>
                    </li>
                  );
                })}
              </ul>
            </details>
          ))}
          {picked.size > 0 && (
            <div className="sticky bottom-0 border-t border-line bg-surface p-3">
              <button onClick={() => void insert()} disabled={busy || !to || !shelf} className="btn-primary min-h-10 w-full justify-center active:scale-[0.98]">
                <span className="truncate">
                  Insert {picked.size} into <span translate="no">{to?.name ?? "…"}</span>
                </span>
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
