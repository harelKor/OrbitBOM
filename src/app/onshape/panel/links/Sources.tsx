"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { HUB, shortVersion, stepsTo, type Link } from "@/lib/panel/links";
import { update } from "@/lib/panel/linksRun";
import type { LiveRow } from "@/lib/panel/live";
import { Section, Versions } from "../ui";
import { ChangeList } from "./ChangeList";
import { changesOf, inTheShop, rowsByName, startedRow, told, type Change } from "./changes";
import type { Part } from "./part";
import type { Source } from "./useLinks";

export type Seen = { changes: Change[]; unread: number; rows: Map<string, LiveRow[]> };
type Moving = { s: Source; links: Link[] };
// What has to be asked before an update: parts the shop already works on that change, and parts that go.
type Ask = { moving: Moving[]; shop: { c: Change; r: LiveRow }[]; gone: Change[] };

// The documents this one takes from: which version, which tabs, what a newer one changes, and the update.
export function Sources({ b, call, links, run, busy }: Part) {
  const { doc, answer, sources, others } = links;
  const [seen, setSeen] = useState<Record<string, Seen | "reading" | string>>({});
  const [ask, setAsk] = useState<Ask | null>(null);
  const live = doc.links.filter((l) => !l.vid && l.did === doc.did);
  const behind = sources.filter((s) => s.at.newest && (s.at.behind.length || s.at.strays.length));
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

  const fine = sources.filter((s) => !behind.includes(s));
  const row = (s: Source) => {
    const state = seen[keyOf(s)];
    const late = s.at.behind.length > 0;
    const stray = s.at.strays.length > 0;
    const versionOf = (l: Link) => shortVersion(s.at.held.find((v) => v.id === l.vid)?.name ?? "?");
    const moving = { s, links: late ? s.at.behind : s.at.strays };
    const held = [...new Set((late || stray ? moving.links : s.links).map(versionOf))].join(", ");
    const tabs = [...new Set(s.links.map((l) => l.tab))].map((tab) => ({ tab, links: s.links.filter((l) => l.tab === tab) }));
    const parts = s.links.reduce((n, l) => n + l.ids.length, 0);
    const empty = s.links.reduce((n, l) => n + (l.kind === "derive" ? l.empty : 0), 0);
    return (
      <div key={s.did} className="px-3 py-1">
        <div className="flex min-h-9 items-center gap-2">
          <b translate="no" dir="auto" className="min-w-0 flex-1 truncate" title={s.name}>
            {s.name}
          </b>
          {stray && !late && <Badge tone="warn">Another branch</Badge>}
          {(late || stray) && s.at.newest ? <Versions at={held} to={shortVersion(s.at.newest.name)} /> : <Versions at={null} to={held} />}
          {answer.can && (late || stray) && s.at.newest && (
            <button onClick={() => check([moving])} disabled={busy} className="btn h-8 w-18 shrink-0 justify-center px-2 text-xs active:scale-[0.98]">
              Update
            </button>
          )}
        </div>
        {(late || stray) &&
          s.at.since
            .filter((v) => v.description || shortVersion(v.name) !== v.name)
            .slice(0, 4)
            .map((v) => (
              <p key={v.id} translate="no" dir="auto" className="truncate text-xs text-muted" title={v.description || v.name}>
                {v.name}
                {v.description ? `: ${v.description}` : ""}
              </p>
            ))}
        {(late || stray) && s.at.newest && typeof state !== "object" && (
          <button onClick={() => void look(s, moving.links).catch(() => {})} disabled={busy || state === "reading"} className="min-h-7 text-xs font-semibold text-accent hover:underline disabled:opacity-50">
            {state === "reading" ? "Comparing…" : "What changed"}
          </button>
        )}
        {typeof state === "string" && state !== "reading" && <p className="text-xs text-bad">{state}</p>}
        {typeof state === "object" && <ChangeList b={b} call={call} source={s} seen={state} />}
        <details className="text-xs text-muted">
          <summary className="min-h-7 cursor-pointer py-1 tabular-nums">
            {parts === 1 ? "1 part" : `${parts} parts`} in {tabs.length === 1 ? <span translate="no">{tabs[0].tab}</span> : `${tabs.length} tabs`}
            {empty > 0 && <span className="text-warn">, {empty} not found</span>}
          </summary>
          <ul className="pb-1">
            {tabs.map(({ tab, links: list }) => (
              <li key={tab} className="flex gap-2">
                <span translate="no" dir="auto" className="min-w-0 flex-1 truncate">
                  {tab}
                </span>
                <span className="shrink-0 tabular-nums">{((n) => (n === 1 ? "1 part" : `${n} parts`))(list.reduce((n, l) => n + l.ids.length, 0))}</span>
                <b translate="no" className={`shrink-0 ${list.some((l) => s.at.behind.includes(l) || s.at.strays.includes(l)) ? "text-warn" : ""}`}>
                  {[...new Set(list.map(versionOf))].join(", ")}
                </b>
              </li>
            ))}
          </ul>
        </details>
      </div>
    );
  };
  return (
    <>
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
      {!sources.length && <p className="p-4 text-muted">Nothing here is taken from another document.</p>}
      {behind.length > 0 && (
        <Section
          title="To update"
          n={behind.length}
          right={
            answer.can && behind.filter((s) => s.at.behind.length).length > 1 ? (
              <button onClick={() => check(behind.filter((s) => s.at.behind.length).map((s) => ({ s, links: s.at.behind })))} disabled={busy} className="btn-primary h-8 shrink-0 px-3 text-xs active:scale-[0.98]">
                Update all
              </button>
            ) : null
          }
        >
          {behind.map(row)}
        </Section>
      )}
      {fine.length > 0 && (
        <Section title="Up to date" n={fine.length}>
          {fine.map(row)}
        </Section>
      )}
      {(live.length > 0 || others > 0) && (
        <p className="border-b border-line px-3 py-2 text-xs text-muted">
          {live.length > 0 && (
            <>
              Follow by themselves:{" "}
              <span translate="no">{[...new Set(live.map((l) => `${l.tab} (${doc.tabs.find((t) => t.eid === l.srcEid)?.name ?? HUB})`))].join(", ")}</span>.{" "}
            </>
          )}
          {others > 0 && (others === 1 ? "1 bought part's document stays on its version." : `${others} bought parts' documents stay on their version.`)}
        </p>
      )}
    </>
  );
}
