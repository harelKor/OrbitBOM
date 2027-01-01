"use client";

// The robots' parts as a finder for Scan's camera (inventory/scan/Scanner.tsx), wherever Scan was opened: the part
// measured on the mat is held against every robot's shapes (lib/scan/), the Old folder's too. The list then goes down to
// one robot, whose shapes are gone through again on their own, with no second scan.
import { useEffect, useRef, useState } from "react";
import type { BomFinder } from "@/components/inventory/scan/Scanner";
import type { Item } from "@/components/inventory/types";
import type { FoundPart, ScanRobot } from "@/lib/data/partShapes";
import { teethIn } from "@/lib/recognize/match";
import { judge, NO_PARTS, type PartVerdict } from "@/lib/scan/parts";
import type { MatEye } from "./matEye";
import { loadFound, loadMeshes, loadParts, type PartSets } from "./partFinder";
import { PartsFound } from "./PartsFound";

const SHOWN = 8;
const POOR = 0.8; // nothing on the robot picked fits better: every robot's are gone through
const BETTER = 0.05;
// The robot picked in the last scan of this visit: whoever sorts one robot's box of parts picks it once.
let lastPicked: string | null = null;

// `page`: the robot whose page Scan was opened on.
export function useRobotParts(page: string | null, items: Item[] | undefined): BomFinder {
  const sets = useRef<PartSets>({ now: null, old: null });
  const [arrived] = useState(() => {
    let done = () => {};
    const all = new Promise<void>((r) => (done = r));
    return { all, done };
  });
  const [picked, setPicked] = useState<string | null>(page ?? lastPicked);
  const [robots, setRobots] = useState<{ now: ScanRobot[]; old: ScanRobot[] }>({ now: [], old: [] });
  const [seen, setSeen] = useState<{ robot: string | null; verdict: PartVerdict } | null>(null);
  const [asked, setAsked] = useState(false); // a part on the mat was measured in this scan
  const eye = useRef<MatEye | null>(null);
  const given = useRef<MatEye | null>(null); // the worker that has the shapes
  const queue = useRef<Promise<unknown>>(Promise.resolve()); // one question at a time: the worker keeps the last one's

  useEffect(() => {
    let gone = false;
    void Promise.all([loadParts(false), loadParts(true)]).then(([now, old]) => {
      if (gone) return;
      sets.current = { now, old };
      setRobots({ now: now?.robots ?? [], old: old?.robots ?? [] });
      arrived.done();
    });
    return () => {
      gone = true;
    };
  }, [arrived]);

  // The part last measured against this robot's shapes, or everyone's. Null: it couldn't be done.
  const compare = (robot: string | null): Promise<PartVerdict | null> => {
    const run = async () => {
      await arrived.all;
      const e = eye.current;
      const { now, old } = sets.current;
      const both = [now, old].flatMap((s) => s ?? []);
      if (!e || !both.length) return null;
      if (given.current !== e) {
        e.index([...new Map(both.flatMap((s) => s.shapes).map((s) => [s.shape, s])).values()]);
        given.current = e;
      }
      const parts = both.flatMap((s) => s.parts);
      const only = robot ? [...new Set(parts.filter((p) => p.robotId === robot).map((p) => p.shape))] : null;
      const need = await e.could(only);
      if (!need) return null;
      const fitted = await e.fit(await loadMeshes(need));
      return fitted && judge(fitted, parts, { robotId: robot, first: page, last: new Set(old?.robots.map((r) => r.id)) });
    };
    const answer = queue.current.then(run, run).catch(() => null);
    queue.current = answer;
    return answer;
  };

  // One with no 3D shapes at all has nothing to look through: then it's every robot's.
  const all = [...robots.now, ...robots.old];
  const only = !all.length || all.some((r) => r.id === picked) ? picked : null;
  const counted = only ? all.filter((r) => r.id === only) : all;
  const unread = counted.reduce((n, r) => n + r.unread, 0);
  // A few can never be read; it's worth saying only when a good share is missing, as on a robot that's new here.
  const missing = unread > counted.reduce((n, r) => n + r.shapes, 0) / 10 ? unread : 0;
  const pickRobot = (id: string | null) => {
    setPicked((lastPicked = id));
    setSeen(null);
    void compare(id).then((v) => setSeen({ robot: id, verdict: v ?? NO_PARTS }));
  };
  return {
    async look(e) {
      eye.current = e;
      setAsked(true);
      setSeen(null);
      await arrived.all;
      const known = [sets.current.now, sets.current.old].some((s) => s?.robots.some((r) => r.id === picked));
      let robot = known ? picked : null;
      let v = await compare(robot);
      if (robot && (v?.best[0]?.score ?? 0) < POOR) {
        const every = await compare(null);
        if (every && (every.best[0]?.score ?? 0) > (v?.best[0]?.score ?? 0) + BETTER) {
          [v, robot] = [every, null];
          setPicked(null);
        }
      }
      setSeen({ robot, verdict: v ?? NO_PARTS });
      return v ?? NO_PARTS;
    },
    forget() {
      setAsked(false);
      setSeen(null);
    },
    show: (photo, { teeth, folded, onPick }) =>
      asked ? (
        <Parts key={photo} items={items} teeth={teeth} folded={folded} verdict={seen?.verdict ?? null} unread={missing} robots={robots} robot={only} onRobot={pickRobot} onPick={onPick} />
      ) : (
        !teeth && <p className="text-sm text-muted">A part of a robot? Put it on the mat and scan it.</p>
      ),
  };
}

function Parts({
  items,
  teeth,
  folded,
  verdict,
  ...shown
}: {
  items: Item[] | undefined; // bought parts that are one of these are in the list of items
  teeth: string | null; // counted: a part named with another count isn't it
  folded: boolean;
  verdict: PartVerdict | null; // null: still comparing
  unread: number;
  robots: { now: ScanRobot[]; old: ScanRobot[] };
  robot: string | null;
  onRobot: (id: string | null) => void;
  onPick: (partId: string) => void;
}) {
  const [opened, setOpened] = useState(false);
  const [got, setGot] = useState<{ of: PartVerdict; parts: FoundPart[] } | null>(null);
  useEffect(() => {
    if (!verdict) return;
    let gone = false;
    const ours = new Set(items?.map((i) => i.id));
    void loadFound(verdict.best.filter((h) => !h.itemId || !ours.has(h.itemId)).slice(0, SHOWN).map((h) => h.partIds[0])).then((parts) => !gone && setGot({ of: verdict, parts: parts ?? [] }));
    return () => {
      gone = true;
    };
  }, [verdict, items]);
  const parts = (got?.parts ?? []).filter((p) => !teeth || (teethIn(p.name) ?? teeth) === teeth);
  // Under a counted gear, plates of about its size only get in the way: open at once only for one named so.
  if (!opened && (folded || (teeth && !parts.some((p) => teethIn(p.name) === teeth))))
    return (
      <button type="button" className="btn min-h-11 w-full justify-center active:scale-[0.98]" onClick={() => setOpened(true)}>
        A part of a robot?
      </button>
    );
  return <PartsFound {...shown} parts={parts} clear={!!verdict?.clear && got?.of === verdict && got.parts[0]?.id === verdict.best[0]?.partIds[0]} loading={!verdict || got?.of !== verdict} />;
}
