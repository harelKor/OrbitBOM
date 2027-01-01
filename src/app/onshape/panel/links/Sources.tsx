"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { HUB, shortVersion, stepsTo, type Link } from "@/lib/panel/links";
import { update } from "@/lib/panel/linksRun";
import type { LiveRow } from "@/lib/panel/live";
import { ChangeList } from "./ChangeList";
import { changesOf, inTheShop, rowsByName, startedRow, told, type Change } from "./changes";
import type { Part } from "./part";
import type { Source } from "./useLinks";

export type Seen = { changes: Change[]; unread: number; rows: Map<string, LiveRow[]> };
type Moving = { s: Source; links: Link[] };
// What has to be asked before an update: parts the shop already works on that change, and parts that go.
type Ask = { moving: Moving[]; shop: { c: Change; r: LiveRow }[]; gone: Change[] };

// The documents this one takes from: which version, which tabs, what a newer one changes, and the update.
export function Sources({ b, call, links, run, busy, reading, onRead }: Part & { reading: boolean; onRead: () => void }) {
  const { doc, answer, sources, others } = links;
  const [seen, setSeen] = useState<Record<string, Seen | "reading" | string>>({});
  const [ask, setAsk] = useState<Ask | null>(null);
  const live = doc.links.filter((l) => !l.vid && l.did === doc.did);
  const behind = sources.filter((s) => s.at.behind.length);
  const keyOf = (s: Source) => `${s.did} ${s.at.newest?.id} ${[...new Set(s.links.map((l) => l.vid))].join()}`;

  const look = async (s: Source, which: Link[]): Promise<Seen> => {
    const key = keyOf(s);
    const had = seen[key];
    if (typeof had === "object") return had;
    setSeen((x) => ({ ...x, [key]: "reading" }));
    try {
      const [found, rows] = await Promise.all([changesOf(call, s, which), rowsByName(doc, b.place)]);
      const now = { ...found, rows };
      setSeen((x) => ({ ...x, [key]: now }));
      return now;
    } catch (e) {
      const why = e instanceof Error ? e.message : "Onshape didn't answer.";
      setSeen((x) => ({ ...x, [key]: why }));
      throw new Error(why);
    }
  };

  const go = (moving: Moving[]) => {
    setAsk(null);
    const what = moving.map(({ s }) => `${s.name} to ${shortVersion(s.at.newest!.name)}`).join(", ");
    return run(async (say) => told(await update(call, doc, stepsTo(moving.flatMap(({ s, links }) => links.map((link) => ({ link, to: s.at.newest!.id }))), doc.tabs), what, say), what));
  };
  const check = async (moving: Moving[]) => {
    let wait: Ask | null = null;
    await run(async (say) => {
      say("Looking at what changes");
      const found = await Promise.all(moving.map(async (m) => ({ m, x: await look(m.s, m.links) })));
      const taken = found.flatMap(({ x }) => x.changes.filter((c) => c.tabs.length).map((c) => ({ c, r: startedRow(x.rows.get(c.was && c.what !== "material" ? c.was : c.name)) })));
      const shop = taken.flatMap(({ c, r }) => (r && (c.what === "shape" || c.what === "material") ? [{ c, r }] : []));
      const gone = taken.filter(({ c }) => c.what === "removed").map(({ c }) => c);
      wait = { moving, shop, gone };
      return null;
    });
    const w = wait as Ask | null; // null: it couldn't be looked at, which is said
    if (!w) return;
    if (w.shop.length || w.gone.length) setAsk(w);
    else await go(moving);
  };

  return (
    <div className="border-b border-line">
      {ask && (
        <div className="space-y-2 border-b border-line bg-warn/10 p-3">
          {ask.shop.length > 0 && <b className="block text-warn">The shop already works on parts this changes</b>}
          <ul className="max-h-60 space-y-1 overflow-y-auto text-xs">
            {ask.shop.map(({ c, r }) => (
              <li key={`${c.srcEid}${c.newId}`}>
                <b translate="no">{c.name}</b>: {inTheShop(r)}
              </li>
            ))}
            {ask.gone.map((c) => (
              <li key={`${c.srcEid}${c.oldId}`}>
                <b translate="no">{c.name}</b>: gone in the new version, from <span translate="no">{c.tabs.join(", ")}</span>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <button onClick={() => go(ask.moving)} disabled={busy} className="btn-primary min-h-9 active:scale-[0.98]">
              Update anyway
            </button>
            <button onClick={() => setAsk(null)} className="btn min-h-9 active:scale-[0.98]">
              Cancel
            </button>
          </div>
        </div>
      )}
      <div className="flex min-h-12 items-center gap-2 px-3 py-2">
        <p className="min-w-0 flex-1 font-semibold">
          {behind.length ? `${behind.length} of ${sources.length} behind` : sources.length ? <span className="text-ok">All on the newest version</span> : <span className="font-normal text-muted">Nothing here is taken from another document.</span>}
        </p>
        <button onClick={onRead} disabled={reading || busy} className="btn h-8 px-2.5 text-xs active:scale-[0.98]">
          {reading ? "Reading…" : "Refresh"}
        </button>
        {answer.can && behind.length > 0 && (
          <button onClick={() => check(behind.map((s) => ({ s, links: s.at.behind })))} disabled={busy} className="btn-primary h-8 px-2.5 text-xs active:scale-[0.98]">
            Update all
          </button>
        )}
      </div>
      {sources.map((s) => {
        const state = seen[keyOf(s)];
        const late = s.at.behind.length > 0;
        const stray = s.at.strays.length > 0;
        const tabs = [...new Set(s.links.map((l) => l.tab))].map((tab) => ({ tab, links: s.links.filter((l) => l.tab === tab) }));
        const versionOf = (l: Link) => s.at.held.find((v) => v.id === l.vid)?.name ?? "?";
        const moving = { s, links: late ? s.at.behind : s.at.strays };
        return (
          <section key={s.did} className="space-y-1.5 border-t border-line p-3">
            <h2 className="flex items-center gap-2">
              <b translate="no" dir="auto" className="min-w-0 truncate">
                {s.name}
              </b>
              {late ? (
                <Badge tone="warn">
                  <span>
                    <span translate="no">{shortVersion(s.at.newest!.name)}</span> is out
                  </span>
                </Badge>
              ) : stray ? (
                <Badge tone="warn">Another branch</Badge>
              ) : s.at.newest ? (
                <Badge tone="ok">{shortVersion(s.at.newest.name)}</Badge>
              ) : (
                <Badge>No newer version known</Badge>
              )}
            </h2>
            <ul className="text-xs text-fg-2">
              {tabs.map(({ tab, links: list }) => (
                <li key={tab} className="flex gap-2">
                  <span translate="no" dir="auto" className="min-w-0 flex-1 truncate">
                    {tab}
                  </span>
                  <span className="shrink-0 text-muted tabular-nums">
                    {((n) => (n === 1 ? "1 part" : `${n} parts`))(list.reduce((n, l) => n + l.ids.length, 0))}
                    {list.some((l) => l.empty > 0 && l.kind === "derive") && ` (${list.reduce((n, l) => n + l.empty, 0)} not found)`}
                  </span>
                  <b translate="no" className={`shrink-0 ${list.some((l) => s.at.behind.includes(l) || s.at.strays.includes(l)) ? "text-warn" : ""}`}>
                    {[...new Set(list.map(versionOf))].map(shortVersion).join(", ")}
                  </b>
                </li>
              ))}
            </ul>
            {s.at.since.length > 0 && (
              <ul className="text-xs text-muted">
                {s.at.since.filter((v) => v.description || shortVersion(v.name) !== v.name).slice(0, 6).map((v) => (
                  <li key={v.id} translate="no" dir="auto" className="truncate">
                    {v.name}
                    {v.description ? `: ${v.description}` : ""}
                  </li>
                ))}
              </ul>
            )}
            {(late || stray) && s.at.newest && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button onClick={() => void look(s, moving.links).catch(() => {})} disabled={busy || state === "reading" || typeof state === "object"} className="btn h-8 px-2.5 text-xs active:scale-[0.98]">
                  {state === "reading" ? "Comparing…" : "See changes"}
                </button>
                {answer.can && (
                  <button onClick={() => check([moving])} disabled={busy} className="btn h-8 px-2.5 text-xs active:scale-[0.98]">
                    <span>
                      {late ? "Update to" : "Move to"} <span translate="no">{shortVersion(s.at.newest.name)}</span>
                    </span>
                  </button>
                )}
              </div>
            )}
            {typeof state === "string" && state !== "reading" && <p className="text-xs text-bad">{state}</p>}
            {typeof state === "object" && <ChangeList b={b} call={call} source={s} seen={state} />}
          </section>
        );
      })}
      {live.length > 0 && (
        <p className="border-t border-line px-3 py-2 text-xs text-muted">
          Follow by themselves:{" "}
          <span translate="no">
            {[...new Set(live.map((l) => `${l.tab} (${doc.tabs.find((t) => t.eid === l.srcEid)?.name ?? HUB})`))].join(", ")}
          </span>
        </p>
      )}
      {others > 0 && <p className="border-t border-line px-3 py-2 text-xs text-muted">{others} documents of bought parts stay on their version.</p>}
    </div>
  );
}
