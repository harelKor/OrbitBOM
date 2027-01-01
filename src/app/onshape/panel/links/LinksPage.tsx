"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { shortVersion } from "@/lib/panel/links";
import { lastUndo, putBack, type Say } from "@/lib/panel/linksRun";
import { useBridge, type Bridge } from "../live/useBridge";
import { InsertBasepart } from "./InsertBasepart";
import { SendVersion } from "./SendVersion";
import { Sources } from "./Sources";
import { TakeFrom } from "./TakeFrom";
import { useLinks } from "./useLinks";

export type Note = { tone: "ok" | "bad"; lines: string[] };
// Runs one change: shows what it's doing, keeps every other button still, says how it ended and reads the links again.
export type Run = (job: (say: Say) => Promise<Note | null>) => Promise<void>;

export function LinksPage({ query }: { query: string }) {
  return <LinksView b={useBridge()} query={query} />;
}

// Apart from its line to Onshape, so /dev/links can show it on a made-up document.
export function LinksView({ b, query }: { b: Bridge; query: string }) {
  const { place, bridge, tell } = b;
  const { call, links, error, reading, reload } = useLinks(b, bridge >= 2);
  const [doing, setDoing] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [view, setView] = useState<"links" | "insert" | "take">("links");
  const [late, setLate] = useState(false); // nobody around this page answered: Onshape's own panel

  useEffect(() => {
    const t = setTimeout(() => setLate(true), 1500);
    return () => clearTimeout(t);
  }, []);

  const run = useCallback<Run>(
    async (job) => {
      setNote(null);
      setDoing("Starting");
      const ws = links?.doc;
      const before = ws && lastUndo(ws)?.id;
      try {
        setNote(await job(setDoing));
      } catch (e) {
        setNote({ tone: "bad", lines: [e instanceof Error ? e.message : "Onshape didn't answer.", ws && lastUndo(ws)?.id !== before ? "Part of it may be done. Put back undoes it." : "Nothing was changed."] });
      }
      setDoing(null);
      reload();
      tell({ type: "again" }); // the strip's line
    },
    [links?.doc, reload, tell],
  );

  const home = (
    <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
      <Link href={`/onshape/panel?${query}`} className="text-xs text-accent" aria-label="Back">
        ←
      </Link>
      <h1 className="font-bold">Links</h1>
      {links && (
        <span translate="no" dir="auto" className="min-w-0 flex-1 truncate text-end text-xs text-muted">
          {links.doc.name}
        </span>
      )}
    </div>
  );
  const said = (text: React.ReactNode) => (
    <div className="text-sm">
      {home}
      <p className="p-3 text-muted">{text}</p>
    </div>
  );
  if (bridge === 0) return said(late ? "This works in the OrbitParts extension for Chrome." : "Loading…");
  if (bridge < 2)
    return said(
      <>
        This needs the new copy of the OrbitParts extension.{" "}
        <a href="/extension" target="_blank" rel="noreferrer" className="font-semibold text-accent hover:underline">
          Get it
        </a>
      </>,
    );
  if (place && place.wvm !== "w") return said("A version is open here. Open the document itself to work on its links.");
  if (!links) return said(error ?? "Reading the document's tabs…");

  const undo = lastUndo(links.doc);
  const undoIt = () =>
    run(async (say) => {
      const { failed } = await putBack(call, links.doc, undo!, say);
      return failed.length ? { tone: "bad", lines: failed.map((f) => `${f.tab} wasn't put back: ${f.why}`) } : { tone: "ok", lines: [`Put back: ${undo!.what}.`] };
    });
  const part = { b, call, links, run, busy: !!doing };
  const used = new Map<string, { name: string; robot: string | null; parts: Set<string>; versions: Set<string> }>();
  for (const u of links.answer.usedBy.filter((x) => x.kind === "derive")) {
    const k = `${u.did}/${u.wid}`;
    const row = used.get(k) ?? { name: u.name, robot: u.robot, parts: new Set(), versions: new Set() };
    u.parts.forEach((p) => row.parts.add(p));
    if (u.version) row.versions.add(shortVersion(u.version));
    used.set(k, row);
  }

  return (
    <div className="text-sm">
      {home}
      {(doing || note || undo) && (
        <div className="sticky top-0 z-10 space-y-2 border-b border-line bg-surface px-3 py-2.5" role="status">
          {doing ? (
            <p className="flex items-center gap-2 font-semibold">
              <span className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-accent border-t-transparent" />
              <span>{doing}…</span>
            </p>
          ) : (
            <>
              {note?.lines.map((l, i) => (
                <p key={i} className={i === 0 ? `font-semibold ${note.tone === "ok" ? "text-ok" : "text-bad"}` : "text-xs text-fg-2"}>
                  {l}
                </p>
              ))}
              {undo && links.answer.can && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="min-w-0 flex-1 truncate text-muted" title={undo.what}>
                    Last change: <span translate="no">{undo.what}</span>, {new Date(undo.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                  </span>
                  <button onClick={undoIt} className="btn h-8 shrink-0 px-2.5 text-xs active:scale-[0.98]">
                    Put back
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
      {error && !doing && <p className="border-b border-line px-3 py-2 text-xs text-bad">{error}</p>}
      {view === "insert" ? (
        <InsertBasepart {...part} onClose={() => setView("links")} />
      ) : view === "take" ? (
        <TakeFrom {...part} onClose={() => setView("links")} />
      ) : (
        <>
          <Sources {...part} reading={reading} onRead={reload} />
          {links.answer.can && (
            <div className="flex flex-wrap gap-2 border-b border-line p-3">
              {links.answer.here?.model !== "basepart" && (
                <button onClick={() => setView("insert")} disabled={!!doing} className="btn min-h-9 flex-1 justify-center active:scale-[0.98]">
                  Insert from Basepart
                </button>
              )}
              <button onClick={() => setView("take")} disabled={!!doing} className="btn min-h-9 flex-1 justify-center active:scale-[0.98]">
                Take from another system
              </button>
            </div>
          )}
          {used.size > 0 && (
            <div className="space-y-1 border-b border-line p-3">
              <h2 className="font-semibold">Who takes from here</h2>
              {[...used].map(([k, u]) => (
                <p key={k} className="text-xs text-fg-2">
                  <b translate="no">{u.name}</b>
                  {u.robot && <span translate="no"> ({u.robot})</span>}{" "}
                  <span className="tabular-nums" title={[...u.parts].join(", ")}>
                    {u.parts.size ? `uses ${u.parts.size} of your parts` : "uses your parts"}
                  </span>
                  {u.versions.size > 0 && <span translate="no"> ({[...u.versions].join(", ")})</span>}
                </p>
              ))}
            </div>
          )}
          {links.answer.can && (links.answer.here?.model === "basepart" || used.size > 0) && <SendVersion {...part} takers={used.size} />}
        </>
      )}
    </div>
  );
}
