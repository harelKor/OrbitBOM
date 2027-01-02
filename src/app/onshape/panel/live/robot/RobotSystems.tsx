"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { sumUp, todoOf, type Row, type WholeRobot } from "@/lib/panel/wholeRobot";
import { Ended } from "../../robot/Ended";
import { useSystems } from "../../robot/useSystems";
import { Doing, Versions } from "../../ui";
import { Close } from "../Close";
import type { StripProps } from "../strip";

const MOST = 4; // more than these are on the page
const EVERY_MS = 2 * 60_000; // somebody may press Update CAD meanwhile (our own database, no Onshape calls)
const button = "h-7 shrink-0 px-2.5 text-xs active:scale-[0.98]";

// On the robot's own assembly the strip is where systems go in and move to their newest (Harel, 2027-01-02: "make it only
// easier to insert the systems into the assembly and update them directly"): each with its button, no page to open.
// Quiet when every system is in at its newest. `hidden`: something else has the strip; a change goes on meanwhile.
export function RobotSystems({ b, live, query, hidden }: StripProps & { hidden: boolean }) {
  const { place, again, tell, ask } = b;
  const robotId = live?.robot?.id;
  const [robot, setRobot] = useState<{ word: string; robot: WholeRobot & { can: boolean } } | null>(null);
  const [folded, setFolded] = useState(false);

  useEffect(() => {
    if (!robotId) return;
    let on = true;
    const read = () =>
      fetch(`/onshape/panel/robot/systems?robotId=${robotId}`)
        .then(async (res) => {
          if (!res.ok) return;
          const word = await res.text();
          if (on) setRobot((had) => (had?.word === word ? had : { word, robot: JSON.parse(word) }));
        })
        .catch(() => {});
    void read();
    const t = setInterval(() => document.visibilityState === "visible" && void read(), EVERY_MS);
    return () => {
      on = false;
      clearInterval(t);
    };
  }, [robotId, again]);

  const known = robot?.robot.robotId === robotId ? robot!.robot : null;
  const s = useSystems(b, known, place ? `${place.did}/${place.wvmid}/${place.eid}` : null);
  if (hidden || !known || !s.r) return null;
  const todo = s.seen ? todoOf(s.seen.rows) : { update: [], insert: [] };
  const all = [...todo.update, ...todo.insert];
  const busy = !!s.doing;
  const page = () => tell({ type: "open", path: `/onshape/panel/robot?${query}&robotId=${robotId}` });
  const ids = (rows: Row[]) => rows.map((x) => x.system.id);

  // An update that couldn't be told is said; that the list couldn't be read is the page's to say.
  const ended = s.result || (s.error && s.seen);
  return (
    <>
      {(busy || ended) && (
        <div className="border-b border-line bg-raised px-3 py-2" role="status">
          {busy ? (
            <Doing text={s.doing!} />
          ) : (
            <div className="flex items-start gap-2">
              {s.result ? <Ended result={s.result} /> : <p className="min-w-0 flex-1 text-xs text-bad">{s.error}</p>}
              {s.result && s.result.what !== "back" && s.undo && (
                <button onClick={s.back} className={`btn ${button}`}>
                  Put back
                </button>
              )}
              {s.result && <Close onClose={s.clear} />}
            </div>
          )}
        </div>
      )}
      {all.length > 0 && (
        <div className="border-b border-line">
          <div className="flex min-h-9 items-center gap-1.5 ps-3 pe-1.5">
            <button onClick={() => setFolded((f) => !f)} aria-expanded={!folded} className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-start">
              <b className="truncate">{sumUp(todo)}</b>
              <Icon name="chevron" className={`h-3.5 w-3.5 shrink-0 text-muted transition-transform ${folded ? "" : "rotate-90"}`} />
            </button>
            {known.can && todo.update.length > 1 && (
              <button onClick={() => s.update(ids(todo.update))} disabled={busy} className={`btn-primary ${button}`}>
                Update all
              </button>
            )}
            {known.can && !todo.update.length && todo.insert.length > 1 && (
              <button onClick={() => s.insert(ids(todo.insert))} disabled={busy} className={`btn-primary ${button}`}>
                Insert all
              </button>
            )}
          </div>
          {!folded && (
            <ul className="pb-1.5">
              {all.slice(0, MOST).map((row) => {
                const out = todo.insert.includes(row);
                return (
                  <li key={row.system.id} className="flex min-h-8 items-center gap-2 ps-3 pe-1.5">
                    <button
                      onClick={() => ask("select", { items: row.copies.map((c) => ({ path: [c.id] })) }).catch(() => {})}
                      disabled={out}
                      title={out ? row.system.name : `${row.system.name}: show it in Onshape`}
                      translate="no"
                      dir="auto"
                      className="min-w-0 flex-1 truncate text-start text-xs enabled:hover:text-accent enabled:hover:underline"
                    >
                      {row.system.name}
                    </button>
                    {row.state === "other" && <span className="shrink-0 text-xs text-warn">the other robot&apos;s</span>}
                    <Versions at={row.at} to={row.system.newest!.label} warn={row.state === "other"} />
                    {known.can && (
                      <button onClick={() => (out ? s.insert : s.update)([row.system.id])} disabled={busy} className={`btn w-16 justify-center ${button}`}>
                        {out ? "Insert" : "Update"}
                      </button>
                    )}
                  </li>
                );
              })}
              <li className="flex items-center gap-3 px-3 pt-1 text-xs">
                <button onClick={page} className="font-semibold text-accent hover:underline">
                  {all.length > MOST ? `${all.length - MOST} more, and what changed` : "See what changed"}
                </button>
              </li>
            </ul>
          )}
        </div>
      )}
    </>
  );
}
