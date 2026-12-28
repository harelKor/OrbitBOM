"use client";

// The robots' parts as a finder for Scan's camera (inventory/scan/Scanner.tsx), wherever Scan was opened. Every
// robot's are looked through, the Old folder's too; the list then goes down to one robot, or to a measured size, from
// the looks it kept, with no second scan.
import { useCallback, useEffect, useRef, useState } from "react";
import { eyeState } from "@/components/inventory/scan/eye";
import type { BomFinder } from "@/components/inventory/scan/Scanner";
import type { Item } from "@/components/inventory/types";
import { useCan } from "@/components/shell/ModeContext";
import type { FoundPart, ScanRobot } from "@/lib/data/partLooks";
import { FRAMES, type Look } from "@/lib/recognize/looks";
import { teethIn } from "@/lib/recognize/match";
import type { PartVerdict } from "@/lib/recognize/parts";
import { createLeveller, waysOf } from "./level";
import { learnPart, loadFound, loadParts, partFinder, type PartFinder, type PartSets } from "./partFinder";
import { longestMm, PartsFound } from "./PartsFound";

const SHOWN = 8;
// The robot picked in the last scan of this visit: whoever sorts one robot's box of parts picks it once.
let lastPicked: string | null = null;

// `page`: the robot whose page Scan was opened on.
export function useRobotParts(page: string | null, items: Item[] | undefined): BomFinder {
  const finder = useRef<PartFinder | null>(null);
  const frames = useRef<Look[][][]>([]);
  const [leveller] = useState(createLeveller);
  const [picked, setPicked] = useState<string | null>(page ?? lastPicked);
  const [robots, setRobots] = useState<{ now: ScanRobot[]; old: ScanRobot[] }>({ now: [], old: [] });
  const [longest, setLongest] = useState("");
  const [version, setVersion] = useState(0); // a finder has arrived
  const [loading, setLoading] = useState(true);
  const arrived = useRef(false);
  // The part they opened from the list teaches this look once the scan is over: the last one, since the ones before
  // it were only looked at (Harel, 2026-12-28: "choosing the right part").
  const chosen = useRef<{ id: string; lesson: Look[] } | null>(null);
  const teach = () => {
    if (chosen.current) learnPart(chosen.current.id, chosen.current.lesson);
    chosen.current = null;
  };
  const last = useRef(teach);
  useEffect(() => () => last.current(), []);

  useEffect(() => {
    let gone = false;
    const sets: PartSets = { now: null, old: null };
    const came = () => {
      if (gone || !(sets.now || sets.old)) return;
      const f = partFinder({ ...sets });
      for (const ways of frames.current) f.add(ways);
      finder.current = f;
      arrived.current = true;
      setRobots({ now: sets.now?.robots ?? [], old: sets.old?.robots ?? [] });
      setVersion((n) => n + 1);
    };
    void Promise.all([loadParts(false).then((s) => ((sets.now = s), came())), loadParts(true).then((s) => ((sets.old = s), came()))]).then(() => {
      if (gone) return;
      arrived.current = true;
      setLoading(false);
    });
    return () => {
      gone = true;
    };
  }, []);

  // One with no 3D shapes at all has nothing to look through: then it's every robot's.
  const all = [...robots.now, ...robots.old];
  const only = loading || all.some((r) => r.id === picked) ? picked : null;
  const counted = only ? all.filter((r) => r.id === only) : all;
  const unread = counted.reduce((n, r) => n + r.unread, 0);
  // A few can never be read; it's worth saying only when a good share is missing, as on a robot that's new here.
  const missing = unread > counted.reduce((n, r) => n + r.shapes, 0) / 10 ? unread : 0;
  const mm = longestMm(longest);
  const verdict = useCallback((): PartVerdict => finder.current?.verdict({ robotId: only, first: page, longest: mm }) ?? { best: [], sure: false }, [only, page, mm]);
  return {
    cut(video, view) {
      const cuts = leveller.cut(video, view);
      return cuts && (slow() ? cuts.white : [...cuts.white, ...cuts.plain]);
    },
    take(looks) {
      const ways = waysOf(looks);
      frames.current = [...frames.current, ways].slice(-FRAMES);
      finder.current?.add(ways);
    },
    verdict,
    ready: () => arrived.current,
    forget(wrong) {
      if (wrong) chosen.current = null;
      teach();
      setLongest("");
      frames.current = [];
      finder.current?.forget();
    },
    show: (photo, { teeth, folded }) => (
      <Parts
        key={photo}
        items={items}
        teeth={teeth}
        folded={folded}
        verdict={verdict}
        version={version}
        loading={loading}
        unread={missing}
        robots={robots}
        robot={only}
        onRobot={(id) => setPicked((lastPicked = id))}
        longest={longest}
        onLongest={setLongest}
        onPick={(p) => {
          const lesson = finder.current?.lesson();
          if (lesson) chosen.current = { id: p.id, lesson };
        }}
      />
    ),
  };
}
const slow = () => {
  const e = eyeState();
  return e.kind === "ready" && e.chip === "cpu";
};

function Parts({
  items,
  teeth,
  folded,
  verdict,
  version,
  loading,
  ...shown
}: {
  items: Item[] | undefined; // bought parts that are one of these are in the list of items
  teeth: string | null; // counted: a part named with another count isn't it
  folded: boolean;
  verdict: () => PartVerdict;
  version: number;
  loading: boolean;
  unread: number;
  robots: { now: ScanRobot[]; old: ScanRobot[] };
  robot: string | null;
  onRobot: (id: string | null) => void;
  longest: string;
  onLongest: (text: string) => void;
  onPick: (p: FoundPart) => void;
}) {
  const canTeach = useCan("work");
  const [opened, setOpened] = useState(false);
  const [got, setGot] = useState<{ ask: () => PartVerdict; version: number; parts: FoundPart[] } | null>(null);
  useEffect(() => {
    let gone = false;
    const ours = new Set(items?.map((i) => i.id));
    void loadFound(verdict().best.filter((h) => !h.itemId || !ours.has(h.itemId)).slice(0, SHOWN).map((h) => h.partIds[0])).then((parts) => !gone && setGot({ ask: verdict, version, parts: parts ?? [] }));
    return () => {
      gone = true;
    };
  }, [verdict, version, items]);
  const parts = (got?.parts ?? []).filter((p) => !teeth || (teethIn(p.name) ?? teeth) === teeth);
  // Under a counted gear, plates that look a bit like it only get in the way: open at once only for one named so.
  if (!opened && (folded || (teeth && !parts.some((p) => teethIn(p.name) === teeth))))
    return (
      <button type="button" className="btn min-h-11 w-full justify-center active:scale-[0.98]" onClick={() => setOpened(true)}>
        A part of a robot?
      </button>
    );
  return <PartsFound {...shown} parts={parts} loading={loading || got?.ask !== verdict || got.version !== version} onPick={canTeach ? shown.onPick : undefined} />;
}
