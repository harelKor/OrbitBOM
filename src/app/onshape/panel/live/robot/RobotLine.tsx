"use client";

import { useEffect, useState } from "react";
import { lineOf, type Line, type WholeRobot } from "@/lib/panel/wholeRobot";
import { readAssembly, readRows } from "@/lib/panel/wholeRobotRun";
import { callOf } from "../../links/useLinks";
import type { StripProps } from "../strip";

// Kept for the page's life, by tab and by what may have changed it: the strip draws this line anew each time a comment
// closes, and the robot's assembly takes a few seconds to read.
const kept = new Map<string, Promise<Line | null>>();

// The strip's line on the robot's own assembly (Harel, 2027-01-01): which systems have newer CAD than the robot holds.
// Quiet when all are up to date, and when it couldn't be read: the window says why.
export function RobotLine({ b, live, query }: StripProps) {
  const { ask, place, again } = b;
  const robotId = live?.robot?.id;
  const key = robotId && place?.wvm === "w" ? `${place.did}/${place.wvmid}/${place.eid}/${robotId}/${again}` : null;
  const [line, setLine] = useState<{ key: string; line: Line | null } | null>(null);

  useEffect(() => {
    if (!key) return;
    let on = true;
    const [did, wid, eid, id] = key.split("/");
    const read = async () => {
      const res = await fetch(`/onshape/panel/robot/systems?robotId=${id}`);
      if (!res.ok) throw new Error(String(res.status));
      const call = callOf(ask);
      const [robot, def] = await Promise.all([res.json() as Promise<WholeRobot>, readAssembly(call, { did, wid, eid })]);
      return lineOf(await readRows(call, robot.systems, def));
    };
    if (!kept.has(key)) kept.set(key, read());
    kept.get(key)!.then(
      (l) => on && setLine({ key, line: l }),
      () => kept.delete(key),
    );
    return () => {
      on = false;
    };
  }, [key, ask]);

  // While it's read again after a change, the old line stays away: it may no longer be true.
  const l = line?.key === key ? line?.line : null;
  if (!l) return null;
  return (
    <button onClick={() => b.tell({ type: "open", path: `/onshape/panel/robot?${query}&robotId=${robotId}` })} className="flex min-h-9 w-full items-baseline gap-1.5 border-b border-line px-3 py-2 text-start text-xs hover:bg-raised">
      <span className="min-w-0 flex-1">
        {l.kind === "one" ? (
          <>
            <b translate="no">
              {l.name} {l.newest}
            </b>{" "}
            is out, the robot has <span translate="no">{l.at}</span>
          </>
        ) : l.kind === "other" ? (
          <span className="text-warn">
            <b translate="no">{l.name}</b> here is the other robot&apos;s
          </span>
        ) : l.kind === "older" ? (
          <b>{l.n} systems have newer CAD</b>
        ) : (
          <b>{l.out === 1 ? "1 system isn't in the robot" : `${l.out} systems aren't in the robot`}</b>
        )}
      </span>
      {l.kind !== "out" && l.out > 0 && <span className="shrink-0 text-muted tabular-nums">+{l.out} not in</span>}
      <b className="shrink-0 text-accent">See</b>
    </button>
  );
}
