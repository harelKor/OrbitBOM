"use client";

import { heldIn } from "@/lib/panel/wholeRobot";
import type { Result } from "@/lib/panel/wholeRobotRun";

// Onshape lets several mates have one name: said once, with how many.
const counted = (names: string[]) =>
  [...new Set(names)]
    .map((n) => ({ n, k: names.filter((x) => x === n).length }))
    .map(({ n, k }) => (k > 1 ? `${n} ×${k}` : n))
    .join(", ");
const list = (names: string[]) => <span translate="no">{counted(names)}</span>;
const DID = { update: "Updated", insert: "Inserted", place: "In place", back: "Put back" };

// How a change ended: what was done, and everything that came loose by it.
export function Ended({ result: x }: { result: Result }) {
  const trouble = x.broken.length + x.lost.length + x.away.length + x.failed.length > 0 || !!x.why || !!x.loose;
  // With nothing holding any system, the whole group can be dragged off as one.
  const free = x.what === "insert" && x.done.length > 0 && !heldIn(x.seen.def).held.size;
  return (
    <div className="min-w-0 flex-1 space-y-1 text-xs text-fg-2">
      {x.done.length > 0 && (
        <p className={`text-sm font-semibold ${trouble ? "text-warn" : "text-ok"}`}>
          {DID[x.what]}: {list(x.done)}
        </p>
      )}
      {x.failed.length > 0 && <p className="font-semibold text-bad">Not done: {list(x.failed)}</p>}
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
