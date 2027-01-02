"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import type { Call } from "@/lib/panel/linksRun";
import { canInsert, canUpdate, type Change, type Row } from "@/lib/panel/wholeRobot";
import { seeChanges, type Changes } from "@/lib/panel/wholeRobotRun";
import { Versions } from "../ui";

// What a row says under the system's name, when its versions don't say it all.
function Told({ row }: { row: Row }) {
  const n = <b translate="no">{row.system.newest?.label}</b>;
  const at = <b translate="no">{row.at}</b>;
  switch (row.state) {
    case "no-final":
      return "No assembly linked yet: open it in Onshape and sync it to this system.";
    case "no-cad":
      return row.copies.length ? "In the robot, but it never had an Update CAD: press it in the system's own assembly." : "Nothing to insert yet: press Update CAD in the system's own assembly.";
    case "out":
      return row.system.studio ? "It's a Part Studio: insert it in Onshape." : null;
    case "basepart":
      return "Its Basepart is in the robot, not its Final assembly.";
    case "inside":
      return row.inside ? <>Inside <span translate="no">{row.inside}</span>: open that assembly to update it.</> : "Inside another assembly: open that one to update it.";
    case "newer":
      return <>{at} is newer than its last Update CAD ({n}). Press Update CAD in its own assembly.</>;
    case "live":
      return "Its unfinished design is in the robot, with no version.";
    case "other":
      return <>{at} is the other robot&apos;s version.</>;
    case "mixed":
      return "In the robot more than once, at different versions. Delete one in Onshape.";
    case "unknown":
      return "Its version couldn't be read. Read the list again.";
    default:
      return null;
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
  const todo = canUpdate(row) || canInsert(row);
  const told = Told({ row });
  const small = "min-h-7 text-xs font-semibold text-accent hover:underline disabled:opacity-50";
  return (
    <li className="px-3 py-1">
      <div className="flex min-h-9 items-center gap-2">
        <button onClick={onPick} disabled={!copies.length} title={copies.length ? `${system.name}: show it in Onshape` : system.name} className="flex min-w-0 flex-1 items-center gap-1.5 text-start enabled:hover:text-accent">
          <b translate="no" dir="auto" className="min-w-0 truncate">
            {system.name}
          </b>
          {copies.length > 1 && !system.studio && state !== "mixed" && <Badge tone="warn">In {copies.length} times</Badge>}
          {copies.some((c) => c.suppressed) && <Badge tone="warn">Suppressed</Badge>}
          {(away || misplaced) && <Badge tone="warn">Not in its place</Badge>}
        </button>
        {state === "current" ? <Versions at={null} to={row.at} /> : todo && <Versions at={row.at} to={system.newest!.label} warn={state === "other"} />}
        {can && todo && (
          <button onClick={canInsert(row) ? onInsert : onUpdate} disabled={busy} className="btn h-8 w-18 shrink-0 justify-center px-2 text-xs active:scale-[0.98]">
            {canInsert(row) ? "Insert" : "Update"}
          </button>
        )}
      </div>
      {told && <p className={`text-xs ${state === "no-final" || state === "no-cad" || state === "inside" || state === "out" ? "text-muted" : "text-warn"}`}>{told}</p>}
      {misplaced && !away && <p className="text-xs text-muted">One of its mates holds it where its own CAD doesn&apos;t have it.</p>}
      {(pair || (can && away)) && (
        <div className="flex flex-wrap gap-x-4">
          {pair && (
            <button onClick={see} aria-expanded={!!shown} className={small}>
              {shown ? "Hide changes" : "What changed"}
            </button>
          )}
          {can && away && (
            <button onClick={onPlace} disabled={busy} className={small}>
              Put it in its place
            </button>
          )}
        </div>
      )}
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
