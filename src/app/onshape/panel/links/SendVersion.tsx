"use client";

import { useEffect, useState } from "react";
import { lineOf, nextName, type Version } from "@/lib/panel/links";
import { makeVersion, nothingNew, readHistory } from "@/lib/panel/linksRun";
import type { Part } from "./part";

// Send to systems: an Onshape version of this document, so the ones that take from it see there is something new.
export function SendVersion({ call, links, run, busy, takers }: Part & { takers: number }) {
  const { doc, answer } = links;
  const [line, setLine] = useState<{ versions: Version[]; branched: boolean; same: boolean } | null>(null);
  const [name, setName] = useState<string | null>(null); // as typed
  const [note, setNote] = useState("");

  useEffect(() => {
    let live = true;
    readHistory(call, doc.did)
      .then(async (h) => {
        const versions = lineOf(h, doc.wid);
        const same = await nothingNew(call, doc, versions[0]).catch(() => false);
        if (live) setLine({ versions, branched: h.workspaces.length > 1, same });
      })
      .catch(() => live && setLine({ versions: [], branched: false, same: false }));
    return () => {
      live = false;
    };
  }, [call, doc]);

  const next = line ? nextName(line.versions, line.branched ? (answer.here?.prefix ?? "") : "") : "";
  const called = (name ?? next).trim();
  const send = () =>
    run(async (say) => {
      say(`Making ${called}`);
      await makeVersion(call, doc, called, note.trim());
      await readHistory(call, doc.did, true);
      setName(null);
      setNote("");
      return { tone: "ok", lines: [`${called} is out.`, takers ? "Systems that take from here see it next time they're open." : "Systems that derive from here will see it."] };
    });
  return (
    <form
      className="space-y-2 border-b border-line p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <h2 className="font-semibold">Send to systems</h2>
      <p className="text-xs text-muted">{line?.same ? `Nothing changed since ${line.versions[0].name}.` : "Makes an Onshape version. Until then nobody sees your changes."}</p>
      <div className="flex gap-2">
        <input value={name ?? next} onChange={(e) => setName(e.target.value)} maxLength={100} aria-label="Version name" className="input w-28 shrink-0" />
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} dir="auto" placeholder="What changed, in one line" aria-label="What changed" className="input min-w-0 flex-1" />
      </div>
      <button type="submit" disabled={busy || !line || !called || line.versions.some((v) => v.name === called)} className="btn-primary min-h-9 w-full justify-center active:scale-[0.98]">
        Send {called}
      </button>
    </form>
  );
}
