"use client";

import { useCallback, useState } from "react";
import { shortVersion } from "@/lib/panel/links";
import { lastUndo, putBack, type Say } from "@/lib/panel/linksRun";
import { Again, Head } from "../Head";
import { useBridge, type Bridge } from "../live/useBridge";
import { NeedsExtension } from "../NeedsExtension";
import { Section, Status, Versions } from "../ui";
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

  const inside = view !== "links";
  const head = (
    <Head title={view === "insert" ? "From the Basepart" : view === "take" ? "From another system" : "Derives"} query={query} onBack={inside ? () => setView("links") : undefined} name={inside ? null : links?.doc.name} busy={!!doing}>
      {links && !inside && <Again onClick={reload} disabled={reading || !!doing} />}
    </Head>
  );
  const said = (text: React.ReactNode) => (
    <div className="text-sm">
      {head}
      <div className="p-4 text-muted">{text}</div>
    </div>
  );
  if (bridge < 2) return said(<NeedsExtension />);
  if (place && place.wvm !== "w") return said("A version is open here. Open the document itself to work on its Derives.");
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
      {head}
      <Status doing={doing} undo={links.answer.can ? undo : null} onUndo={undoIt}>
        {note?.lines.map((l, i) => (
          <p key={i} className={i === 0 ? `font-semibold ${note.tone === "ok" ? "text-ok" : "text-bad"}` : "text-xs text-fg-2"}>
            {l}
          </p>
        ))}
      </Status>
      {error && !doing && <p className="border-b border-line px-3 py-2 text-xs text-bad">{error}</p>}
      {view === "insert" ? (
        <InsertBasepart {...part} />
      ) : view === "take" ? (
        <TakeFrom {...part} />
      ) : (
        <>
          <Sources {...part} />
          {links.answer.can && (
            <Section title="Bring parts in">
              <div className="flex gap-2 px-3 pb-1">
                {links.answer.here?.model !== "basepart" && (
                  <button onClick={() => setView("insert")} disabled={!!doing} className="btn min-h-10 flex-1 justify-center active:scale-[0.98]">
                    From the Basepart
                  </button>
                )}
                <button onClick={() => setView("take")} disabled={!!doing} className="btn min-h-10 flex-1 justify-center active:scale-[0.98]">
                  From another system
                </button>
              </div>
            </Section>
          )}
          {used.size > 0 && (
            <Section title="Who takes from here" n={used.size}>
              <ul>
                {[...used].map(([k, u]) => (
                  <li key={k} className="flex min-h-8 items-center gap-2 px-3 text-xs">
                    <span translate="no" dir="auto" className="min-w-0 flex-1 truncate">
                      <b>{u.name}</b>
                      {u.robot && ` (${u.robot})`}
                    </span>
                    {u.parts.size > 0 && (
                      <span className="shrink-0 text-muted tabular-nums" title={[...u.parts].join(", ")}>
                        {u.parts.size === 1 ? "1 part" : `${u.parts.size} parts`}
                      </span>
                    )}
                    <Versions at={null} to={[...u.versions].join(", ") || null} />
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {links.answer.can && (links.answer.here?.model === "basepart" || used.size > 0) && <SendVersion {...part} takers={used.size} />}
        </>
      )}
    </div>
  );
}
