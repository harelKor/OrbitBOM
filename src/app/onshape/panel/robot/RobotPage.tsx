"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LocalTime } from "@/components/ui/LocalTime";
import type { Call } from "@/lib/panel/linksRun";
import { canInsert, canUpdate, heldIn, type RobotNumbersNow, type WholeRobot } from "@/lib/panel/wholeRobot";
import { insertSystems, lastUndo, look, misplaced, putBack, toOrigin, updateSystems, type Result, type Robot, type Say, type Seen } from "@/lib/panel/wholeRobotRun";
import { useBridge } from "../live/useBridge";
import { callOf } from "../links/useLinks";
import { SystemRow } from "./SystemRow";

type Job = (call: Call, r: Robot, say: Say) => Promise<Result>;

export function RobotPage({ query, tab, robot, now, can }: { query: string; tab: string; robot: WholeRobot; now: RobotNumbersNow | null; can: boolean }) {
  const b = useBridge();
  const { place, bridge, ask, tell, again } = b;
  const router = useRouter();
  const call = useMemo(() => callOf(ask), [ask]);
  // Only while the robot's own assembly is the open tab: nothing may go into another one.
  const open = place?.wvm === "w" && `${place.did}/${place.wvmid}/${place.eid}` === tab;
  const r = useMemo<Robot | null>(() => {
    const [did, wid, eid] = tab.split("/");
    return open ? { did, wid, eid } : null;
  }, [open, tab]);
  const reads = useRef(0); // a reading begun before a change doesn't draw over what came after it
  const [seen, setSeen] = useState<Seen | null>(null);
  const [away, setAway] = useState<string[]>([]); // systems whose parts aren't where their own CAD has them
  const [error, setError] = useState<string | null>(null);
  const [doing, setDoing] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [turn, setTurn] = useState(0);
  const [late, setLate] = useState(false); // nobody around this page answered: Onshape's own panel

  useEffect(() => {
    const t = setTimeout(() => setLate(true), 1500);
    return () => clearTimeout(t);
  }, []);

  const on = bridge >= 2;
  useEffect(() => {
    if (!r || !on) return;
    const n = ++reads.current;
    look(call, r, robot.systems, turn > 0).then(
      (s) => {
        if (n !== reads.current) return;
        setSeen(s);
        setError(null);
      },
      (e: Error) => n === reads.current && setError(e.message),
    );
  }, [call, r, on, robot.systems, turn, again]);
  useEffect(() => {
    if (!seen) return;
    let live = true;
    misplaced(call, seen).then((ids) => live && setAway(ids), () => {});
    return () => {
      live = false;
    };
  }, [call, seen]);

  const run = useCallback(
    async (job: Job) => {
      if (!r) return;
      reads.current++;
      setResult(null);
      setError(null);
      setDoing("Starting");
      try {
        const done = await job(call, r, setDoing);
        setResult(done);
        setSeen(done.seen);
      } catch (e) {
        setError(`${e instanceof Error ? e.message : "Onshape didn't answer."} The list may be old: read it again.`);
      }
      setDoing(null);
      tell({ type: "again" }); // the strip's line
    },
    [call, r, tell],
  );

  const head = (
    <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
      <Link href={`/onshape/panel?${query}`} className="text-xs text-accent" aria-label="Back">
        ←
      </Link>
      <h1 className="font-bold">Systems</h1>
      <span translate="no" dir="auto" className="min-w-0 flex-1 truncate text-end text-xs text-muted">
        {robot.name}
      </span>
      {robot.label && (
        <span translate="no" className="shrink-0 rounded-md bg-accent px-1.5 py-0.5 text-xs font-semibold text-white">
          {robot.label}
        </span>
      )}
    </div>
  );
  const said = (text: React.ReactNode) => (
    <div className="text-sm">
      {head}
      <p className="p-3 text-muted">{text}</p>
    </div>
  );
  if (bridge === 0) return said(late ? "This works in the OrbitParts extension for Chrome." : "Loading…");
  if (!on)
    return said(
      <>
        This needs the new copy of the OrbitParts extension.{" "}
        <a href="/extension" target="_blank" rel="noreferrer" className="font-semibold text-accent hover:underline">
          Get it
        </a>
      </>,
    );
  if (place && !r && !doing) return said(place.wvm === "w" ? "Another tab is open. Go back to the robot's own assembly." : "A version is open here. Open the document itself to work on the robot.");
  if (!seen || !r) return said(error ?? "Reading the robot's assembly…");

  const { rows } = seen;
  const older = rows.filter(canUpdate);
  const out = rows.filter(canInsert);
  const empty = !seen.def.rootAssembly?.instances?.length;
  const undo = lastUndo(r);
  const busy = !!doing;
  const update = (ids: string[]) => run((c, at, say) => updateSystems(c, at, robot.systems, ids, say));
  const insert = (ids: string[]) => run((c, at, say) => insertSystems(c, at, robot.systems, ids, say));
  const all = (list: typeof rows) => list.map((x) => x.system.id);

  return (
    <div className="text-sm">
      {head}
      {(doing || result || undo) && (
        <div className="sticky top-0 z-10 space-y-2 border-b border-line bg-surface px-3 py-2.5" role="status">
          {doing ? (
            <p className="flex items-center gap-2 font-semibold">
              <span className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-accent border-t-transparent" />
              <span>{doing}…</span>
            </p>
          ) : (
            <>
              {result && <Said result={result} />}
              {undo && can && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="min-w-0 flex-1 truncate text-muted" title={undo.what}>
                    Last change: <span translate="no">{undo.what}</span>, <LocalTime at={undo.at} style="ago" />
                  </span>
                  <button onClick={() => run((c, at, say) => putBack(c, at, robot.systems, say))} className="btn h-8 shrink-0 px-2.5 text-xs active:scale-[0.98]">
                    Put back
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
      {error && !busy && <p className="border-b border-line px-3 py-2 text-xs text-bad">{error}</p>}
      {can && (empty || older.length > 1 || out.length > 1) && (
        <div className="flex flex-wrap gap-2 border-b border-line p-3">
          {empty && !out.length && <p className="text-muted">The robot is empty, and no system has CAD to insert yet.</p>}
          {older.length > 1 && (
            <button onClick={() => update(all(older))} disabled={busy} className="btn-primary min-h-9 flex-1 justify-center active:scale-[0.98]">
              Update all {older.length}
            </button>
          )}
          {out.length > (empty ? 0 : 1) && (
            <button onClick={() => insert(all(out))} disabled={busy} className={`${empty ? "btn-primary" : "btn"} min-h-9 flex-1 justify-center active:scale-[0.98]`}>
              {out.length === 1 ? "Insert the system" : empty ? `Insert all ${out.length} systems` : `Insert the ${out.length} missing`}
            </button>
          )}
        </div>
      )}
      <ul>
        {rows.map((row) => (
          <SystemRow
            key={row.system.id}
            row={row}
            misplaced={away.includes(row.system.id)}
            can={can}
            busy={busy}
            call={call}
            onPick={() => ask("select", { items: row.copies.map((c) => ({ path: [c.id] })) }).catch(() => {})}
            onInsert={() => insert([row.system.id])}
            onUpdate={() => update([row.system.id])}
            onPlace={() => run((c, at, say) => toOrigin(c, at, robot.systems, [row.system.id], say))}
          />
        ))}
      </ul>
      {!rows.length && <p className="p-3 text-muted">This robot has no systems in OrbitParts yet.</p>}
      {now && <Numbers now={now} robotId={robot.robotId} />}
      <div className="flex items-center gap-2 px-3 py-2.5 text-xs text-muted">
        <span className="min-w-0 flex-1">Newest = the last Update CAD of each system.</span>
        <button
          onClick={() => {
            router.refresh(); // somebody may have pressed Update CAD since
            setTurn((n) => n + 1);
          }}
          disabled={busy}
          className="btn h-8 shrink-0 px-2.5 text-xs active:scale-[0.98]"
        >
          Read again
        </button>
      </div>
    </div>
  );
}

const list = (names: string[]) => <span translate="no">{names.join(", ")}</span>;

// How a change ended: what was done, and everything that came loose by it.
function Said({ result: x }: { result: Result }) {
  const trouble = x.broken.length + x.lost.length + x.away.length + x.failed.length > 0 || !!x.why || !!x.loose;
  // With nothing holding any system, the whole group can be dragged off as one.
  const free = x.what === "insert" && x.done.length > 0 && !heldIn(x.seen.def).held.size;
  return (
    <div className="space-y-1 text-xs text-fg-2">
      {x.done.length > 0 && (
        <p className={`text-sm font-semibold ${trouble ? "text-warn" : "text-ok"}`}>
          {x.what === "update" ? "Updated" : x.what === "insert" ? "Inserted" : x.what === "place" ? "In place" : "Put back"}: {list(x.done)}
        </p>
      )}
      {x.failed.length > 0 && (
        <p className="font-semibold text-bad">
          Not done: {list(x.failed)}
        </p>
      )}
      {x.why && <p className="text-bad">{x.why}</p>}
      {x.broken.length > 0 && (
        <p>
          <b className="text-bad">{x.broken.length === 1 ? "1 mate broke" : `${x.broken.length} mates broke`}</b>: {list(x.broken)}. Fix them in Onshape, or Put back.
        </p>
      )}
      {x.lost.length > 0 && (
        <p>
          <b className="text-bad">Gone from the robot</b>: {list(x.lost)}
        </p>
      )}
      {x.away.length > 0 && (
        <p>
          <b className="text-bad">Moved off its place</b>: {list(x.away)}
        </p>
      )}
      {x.loose && <p>They&apos;re in, but not grouped: {x.loose}</p>}
      {!trouble && x.done.length > 0 && x.what !== "place" && <p>No mate broke and nothing moved.</p>}
      {free && <p>Nothing holds the robot in place: right-click one system in Onshape and choose Fix.</p>}
    </div>
  );
}

// OrbitParts' own numbers, from the last Design check of its 3D model: shown here, run on the CAD page.
function Numbers({ now, robotId }: { now: RobotNumbersNow; robotId: string }) {
  const over = now.kg !== null && now.limitKg !== null && now.kg > now.limitKg;
  const many = now.overlaps.reduce((n, o) => n + o.n, 0);
  return (
    <div className="space-y-1 border-b border-line p-3 text-xs text-fg-2">
      <div className="flex items-baseline gap-2">
        <h2 className="flex-1 text-sm font-semibold text-fg">Design check</h2>
        <a href={`/robots/${robotId}/cad-review`} target="_blank" rel="noreferrer" className="font-semibold text-accent hover:underline">
          {now.check && !now.check.old ? "Open" : "Run it"}
        </a>
      </div>
      {!now.check ? (
        <p>Never run on this robot: it tells the weight and where systems overlap.</p>
      ) : (
        <>
          <p className="tabular-nums">
            {now.kg !== null && <b className={over ? "text-bad" : "text-fg"}>{now.limitKg !== null ? `${now.kg} of ${now.limitKg} kg` : `${now.kg} kg`}</b>}
            {now.kg !== null && " · "}
            {many ? <b className="text-bad">{many === 1 ? "1 overlap between systems" : `${many} overlaps between systems`}</b> : "no overlaps between systems"}
          </p>
          {now.overlaps.slice(0, 5).map((o) => (
            <p key={o.pair.join()} className="tabular-nums">
              <span translate="no">{o.pair.join(" – ")}</span>: {o.n}
            </p>
          ))}
          <p className={now.check.old ? "text-warn" : "text-muted"}>
            <LocalTime at={now.check.at} style="ago" />
            {now.check.old && " · the CAD changed since"}
          </p>
        </>
      )}
    </div>
  );
}
