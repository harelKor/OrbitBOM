"use client";

// Scan from the bar at the top of every page (Harel, 2026-12-28: "a button near the global search bar"): the
// camera of Inventory's Scan, which also knows the robots' parts from their 3D shapes. One window shows what it
// found: a made part with its system, status and place, an item of the inventory with Take. The robot on screen is
// searched first, "All robots" looks wider; a measured longest side narrows the parts.
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { eyeState } from "@/components/inventory/scan/eye";
import { handOver } from "@/components/inventory/scan/handOver";
import { Scanner, type BomFinder } from "@/components/inventory/scan/Scanner";
import type { InvCategory, Item, Location } from "@/components/inventory/types";
import { useFilters } from "@/components/shell/FilterContext";
import { useCan } from "@/components/shell/ModeContext";
import type { FoundPart } from "@/lib/data/partLooks";
import { FRAMES, type Look } from "@/lib/recognize/looks";
import { teethIn } from "@/lib/recognize/match";
import type { PartVerdict } from "@/lib/recognize/parts";
import { stickerPath } from "@/lib/stickers/code";
import { isUuid } from "@/lib/uuid";
import { createLeveller, lookLevel } from "./level";
import { learnPart, loadFound, loadParts, partFinder, type PartFinder } from "./partFinder";
import { longestMm, PartsFound, type PartScope } from "./PartsFound";

type ShelfData = { items: Item[]; categories: InvCategory[]; locations: Location[] };
const SHOWN = 8;

export function ScanAnywhere({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const canAdd = useCan("work");
  const { setFilters } = useFilters();
  const robot = robotIn(usePathname());
  const [shelf, setShelf] = useState<ShelfData | null>(null);
  const [failed, setFailed] = useState(false);
  const bom = useParts(robot, shelf?.items);

  const [taken, setTaken] = useState(0); // the shelf is read again after each Take
  useEffect(() => {
    let gone = false;
    fetch("/api/inventory/shelf")
      .then((r) => (r.ok ? (r.json() as Promise<ShelfData>) : null))
      .catch(() => null)
      .then((s) => {
        if (gone) return;
        if (s) setShelf(s);
        else setFailed(true);
      });
    return () => {
      gone = true;
    };
  }, [taken]);

  return (
    <Dialog open onClose={onClose} title="Scan">
      {shelf ? (
        <Scanner
          canAdd={canAdd}
          items={shelf.items}
          categories={shelf.categories}
          locations={shelf.locations}
          bom={bom}
          // A barcode or part number goes into the search beside the button.
          onCode={(code) => {
            onClose();
            setFilters({ q: code });
          }}
          onPart={(code) => {
            onClose();
            router.push(stickerPath(code));
          }}
          onNew={(draft) => {
            onClose();
            if (!handOver(draft)) router.push("/inventory");
          }}
          onTook={() => setTaken((n) => n + 1)}
          onClose={onClose}
        />
      ) : (
        <p className={`py-16 text-center text-sm text-muted ${failed ? "" : "animate-pulse"}`}>{failed ? "Couldn't reach the server." : "Opening the camera…"}</p>
      )}
    </Dialog>
  );
}

const robotIn = (path: string) => {
  const id = /^\/robots\/([^/]+)/.exec(path)?.[1] ?? "";
  return isUuid(id) ? id : null;
};

// The robots' parts as the camera's finder. The looks of the last frames are kept, so a wider search or a
// typed size answers from them, with no second scan.
function useParts(robot: string | null, items: Item[] | undefined): BomFinder {
  const finder = useRef<PartFinder | null>(null);
  const frames = useRef<Look[][][]>([]);
  const [leveller] = useState(createLeveller);
  const [scope, setScope] = useState<PartScope>(robot ? "robot" : "all");
  const [longest, setLongest] = useState("");
  const [version, setVersion] = useState(0); // a finder has arrived
  const [loading, setLoading] = useState(true);
  const [unread, setUnread] = useState(0);
  const arrived = useRef(false);
  // The part they opened from the list teaches this look once the scan is over: the last one, since the ones before
  // it were only looked at (Harel, 2026-12-28: "choosing the right part").
  const picked = useRef<{ id: string; lesson: Look[] } | null>(null);
  const teach = () => {
    if (picked.current) learnPart(picked.current.id, picked.current.lesson);
    picked.current = null;
  };
  const last = useRef(teach);
  useEffect(() => () => last.current(), []);
  const only = scope === "robot" ? robot : null;

  useEffect(() => {
    let gone = false;
    void loadParts(only).then((set) => {
      if (gone) return;
      const f = set?.shapes.length ? partFinder(set) : null;
      if (f) for (const ways of frames.current) f.add(ways);
      finder.current = f;
      arrived.current = true;
      // A few can never be read; it's worth saying only when a good share is missing, as on a robot that's new here.
      setUnread(set && set.unread > (set.unread + set.shapes.length) / 10 ? set.unread : 0);
      setLoading(false);
      setVersion((n) => n + 1);
    });
    return () => {
      gone = true;
    };
  }, [only]);

  const mm = longestMm(longest);
  const verdict = useCallback((): PartVerdict => finder.current?.verdict({ robotId: only, first: robot, longest: mm }) ?? { best: [], sure: false }, [only, robot, mm]);
  return {
    async look(video, view) {
      const cuts = leveller.cut(video, view);
      if (!cuts) return;
      const ways = await lookLevel(cuts, slow());
      if (!ways) return;
      frames.current = [...frames.current, ways].slice(-FRAMES);
      finder.current?.add(ways);
    },
    verdict,
    ready: () => arrived.current,
    forget(wrong) {
      if (wrong) picked.current = null;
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
        unread={unread}
        scope={scope}
        onScope={
          robot
            ? (s) => {
                if (s === scope) return;
                setLoading(true);
                setScope(s);
              }
            : undefined
        }
        longest={longest}
        onLongest={setLongest}
        onPick={(p) => {
          const lesson = finder.current?.lesson();
          if (lesson) picked.current = { id: p.id, lesson };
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
  scope: PartScope;
  onScope?: (s: PartScope) => void;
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
  return <PartsFound {...shown} bare onAgain={() => {}} parts={parts} loading={loading || got?.ask !== verdict || got.version !== version} onPick={canTeach ? shown.onPick : undefined} />;
}
