"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import type { Call } from "@/lib/panel/linksRun";
import { canInsert, canUpdate, type Change, type Row } from "@/lib/panel/wholeRobot";
import { seeChanges, type Changes } from "@/lib/panel/wholeRobotRun";

// What a row says under the system's name, when it isn't simply at a version.
function Told({ row }: { row: Row }) {
  const n = <b translate="no">{row.system.newest?.label}</b>;
  const at = <b translate="no">{row.at}</b>;
  switch (row.state) {
    case "no-final":
      return "No assembly linked yet: open it in Onshape and sync it to this system.";
    case "no-cad":
      return row.copies.length ? "It never had an Update CAD, so there's nothing to compare with. Open its assembly and press Update CAD." : "No CAD to insert yet: open its assembly and press Update CAD.";
    case "out":
      return row.system.studio ? "Not in the robot. It's a Part Studio: insert it in Onshape." : <>Not in the robot. Newest: {n}</>;
    case "basepart":
      return "Its Basepart is in the robot, not its Final assembly.";
    case "inside":
      return row.inside ? <>Inside <span translate="no">{row.inside}</span>: open that assembly to update it.</> : "Inside another assembly: open that one to update it.";
    case "current":
      return <>{at}, the newest</>;
    case "older":
      return <>In the robot: {at} · newest: {n}</>;
    case "newer":
      return <>{at} is newer than its last Update CAD ({n}). Open its assembly and press Update CAD.</>;
    case "live":
      return <>Its unfinished design is in the robot, with no version. Newest: {n}</>;
    case "other":
      return <>{at} isn&apos;t this robot&apos;s version. Its own newest: {n}</>;
    case "mixed":
      return "In the robot more than once, at different versions. Delete one in Onshape.";
    case "unknown":
      return "Its version couldn't be read. Press Read again.";
  }
}

type Props = { row: Row; misplaced: boolean; can: boolean; busy: boolean; call: Call; onPick: () => void; onInsert: () => void; onUpdate: () => void; onPlace: () => void };
export function SystemRow({ row, misplaced, can, busy, call, onPick, onInsert, onUpdate, onPlace }: Props) {
  const { system, copies, state } = row;
  const [changes, setChanges] = useState<{ of: string; say: string; got: Changes | null; error: string | null } | null>(null);
  const from = copies[0]?.versionId ?? null;
  const to = system.newest?.versionId ?? null;
  const pair = system.final && from && to && canUpdate(row) ? `${from}>${to}` : null;
  const shown = changes && changes.of === pair ? changes : null;
  const see = () => {
    if (shown && !shown.error) return setChanges(null);
    if (!pair) return;
    const put = (x: Partial<NonNullable<typeof changes>>) => setChanges((c) => (c?.of === pair ? { ...c, ...x } : c));
    setChanges({ of: pair, say: "Reading both versions", got: null, error: null });
    seeChanges(call, system.final!, from!, to!, (say) => put({ say })).then((got) => put({ got }), (e: Error) => put({ error: e.message }));
  };
  const away = copies.some((c) => c.away);
  const warn = state === "other" || state === "live" || state === "mixed" || state === "newer" || state === "basepart";
  return (
    <li className="space-y-2 border-b border-line px-3 py-2.5">
      <div className="flex items-start gap-2">
        <button onClick={onPick} disabled={!copies.length} title={copies.length ? "Select it in Onshape" : undefined} className="min-h-9 min-w-0 flex-1 text-start enabled:hover:text-accent">
          <span className="flex flex-wrap items-center gap-1.5">
            <b translate="no" dir="auto" className="min-w-0 truncate">
              {system.name}
            </b>
            {copies.length > 1 && !system.studio && state !== "mixed" && <Badge tone="warn">In {copies.length} times</Badge>}
            {copies.some((c) => c.suppressed) && <Badge tone="warn">Suppressed</Badge>}
            {(away || misplaced) && <Badge tone="warn">Not in its place</Badge>}
          </span>
          <span className={`block text-xs ${warn ? "text-warn" : "text-muted"}`}>
            <Told row={row} />
          </span>
        </button>
        {can && canUpdate(row) && (
          <button onClick={onUpdate} disabled={busy} className="btn-primary h-9 shrink-0 px-3 text-xs active:scale-[0.98]">
            Update
          </button>
        )}
        {can && canInsert(row) && (
          <button onClick={onInsert} disabled={busy} className="btn h-9 shrink-0 px-3 text-xs active:scale-[0.98]">
            Insert
          </button>
        )}
      </div>
      {(pair || (can && away)) && (
        <div className="flex flex-wrap gap-x-4 text-xs font-semibold text-accent">
          {pair && (
            <button onClick={see} aria-expanded={!!shown} className="min-h-8 hover:underline">
              {shown ? "Hide changes" : "See changes"}
            </button>
          )}
          {can && away && (
            <button onClick={onPlace} disabled={busy} className="min-h-8 hover:underline disabled:opacity-50">
              Put it in its place
            </button>
          )}
        </div>
      )}
      {misplaced && !away && <p className="text-xs text-fg-2">None of its parts is where its own CAD has it: one of its mates holds it somewhere else.</p>}
      {shown && (shown.error ? <p className="text-xs text-bad">{shown.error}</p> : shown.got ? <ChangeLines got={shown.got} /> : <p className="text-xs text-muted">{shown.say}…</p>)}
    </li>
  );
}

const WORD: Record<Change["what"], { text: string; tone: "ok" | "bad" | "warn" | "neutral" }> = {
  added: { text: "New", tone: "ok" },
  removed: { text: "Removed", tone: "bad" },
  shape: { text: "Changed", tone: "warn" },
  count: { text: "Amount", tone: "warn" },
  version: { text: "Other version", tone: "neutral" },
  moved: { text: "Moved", tone: "neutral" },
};

function ChangeLines({ got }: { got: Changes }) {
  const main = got.list.filter((c) => c.what !== "moved");
  const moved = got.list.filter((c) => c.what === "moved");
  const line = (c: Change, i: number) => (
    <li key={i} className="flex items-baseline gap-2">
      <span className="w-22 shrink-0">
        <Badge tone={WORD[c.what].tone}>{WORD[c.what].text}</Badge>
      </span>
      <span translate="no" dir="auto" className="min-w-0 flex-1 break-words">
        {c.name}
      </span>
      <span className="shrink-0 text-muted tabular-nums">{c.was !== undefined ? `${c.was} → ${c.copies}` : c.copies > 1 ? `×${c.copies}` : ""}</span>
    </li>
  );
  return (
    <div className="space-y-2 rounded-md bg-raised p-2 text-xs">
      {!got.list.length && !got.unread.length && <p>No part is different between the two.</p>}
      {main.length > 0 && <ul className="space-y-1">{main.map(line)}</ul>}
      {moved.length > 0 && (
        <details open={!main.length && moved.length < 8}>
          <summary className="cursor-pointer font-semibold">{moved.length === 1 ? "1 part only moved" : `${moved.length} parts only moved`}</summary>
          <ul className="mt-1 space-y-1">{moved.map(line)}</ul>
        </details>
      )}
      {got.unread.length > 0 && (
        <p className="text-warn">
          Shapes weren&apos;t compared in <span translate="no">{got.unread.join(", ")}</span>.
        </p>
      )}
    </div>
  );
}
