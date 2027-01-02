"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Call } from "@/lib/panel/linksRun";
import type { WholeRobot } from "@/lib/panel/wholeRobot";
import { insertSystems, lastUndo, look, putBack, toOrigin, updateSystems, type Result, type Robot, type Say, type Seen } from "@/lib/panel/wholeRobotRun";
import type { Bridge } from "../live/useBridge";
import { callOf } from "../links/useLinks";

type Job = (call: Call, r: Robot, say: Say) => Promise<Result>;

// The systems in the robot's assembly, and what moves them: one way for the strip and for the Systems page, which stand
// side by side on the same robot. `tab`: the robot's own assembly (document/workspace/tab); nothing is read or changed
// while another one is open.
export function useSystems(b: Bridge, robot: WholeRobot | null, tab: string | null) {
  const { place, bridge, ask, tell, again } = b;
  const call = useMemo(() => callOf(ask), [ask]);
  const open = bridge >= 2 && place?.wvm === "w" && `${place.did}/${place.wvmid}/${place.eid}` === tab;
  const r = useMemo<Robot | null>(() => {
    const [did, wid, eid] = (tab ?? "").split("/");
    return open ? { did, wid, eid } : null;
  }, [open, tab]);
  const systems = robot?.systems;
  const reads = useRef(0); // a reading begun before a change doesn't draw over what came after it
  const [seen, setSeen] = useState<{ tab: string | null; seen: Seen } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [doing, setDoing] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    if (!r || !systems) return;
    const n = ++reads.current;
    look(call, r, systems, turn > 0).then(
      (s) => {
        if (n !== reads.current) return;
        setSeen({ tab, seen: s });
        setError(null);
      },
      (e: Error) => n === reads.current && setError(e.message),
    );
  }, [call, r, systems, tab, turn, again]);

  const run = useCallback(
    async (job: Job) => {
      if (!r) return;
      reads.current++;
      setResult(null);
      setError(null);
      setDoing("Starting");
      const go = async () => {
        try {
          const done = await job(call, r, setDoing);
          setResult(done);
          setSeen({ tab, seen: done.seen });
        } catch (e) {
          setError(`${e instanceof Error ? e.message : "Onshape didn't answer."} The list may be old: read it again.`);
        }
      };
      // The strip and the page could both be pressed: one change of a robot at a time.
      if (navigator.locks) await navigator.locks.request(`orbit-robot:${r.wid}:${r.eid}`, { ifAvailable: true }, (lock) => (lock ? go() : setError("Another change of this robot is still running.")));
      else await go();
      setDoing(null);
      tell({ type: "again" }); // the other of the two
    },
    [call, r, tab, tell],
  );

  const s = systems ?? [];
  return {
    call,
    r,
    seen: seen?.tab === tab ? seen.seen : null,
    error,
    doing,
    result,
    undo: r && lastUndo(r),
    reread: () => setTurn((n) => n + 1),
    clear: () => setResult(null),
    update: (ids: string[]) => run((c, at, say) => updateSystems(c, at, s, ids, say)),
    insert: (ids: string[]) => run((c, at, say) => insertSystems(c, at, s, ids, say)),
    place: (ids: string[]) => run((c, at, say) => toOrigin(c, at, s, ids, say)),
    back: () => run((c, at, say) => putBack(c, at, s, say)),
  };
}
