"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useCan } from "@/components/shell/ModeContext";
import { Icon } from "@/components/ui/Icon";
import { read } from "@/lib/reads";
import { BrokeWindow, type BrokePart } from "./BrokeWindow";
import { useIsPlaying } from "./PlayingRobots";

// The part window's This broke, on a robot that's playing (Harel, 2026-12-24), with how often the
// part broke and the issue it's in now.
export function PartIssues({ partId, robotId, onLeave }: { partId: string; robotId: string | null; onLeave: () => void }) {
  return useIsPlaying(robotId) ? <Loaded key={partId} partId={partId} onLeave={onLeave} /> : null;
}

function Loaded({ partId, onLeave }: { partId: string; onLeave: () => void }) {
  const work = useCan("work");
  const [info, setInfo] = useState<BrokePart | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const load = useCallback(() => {
    read("partIssues", partId).then(
      (r) => {
        setInfo(r);
        setFailed(false);
      },
      () => setFailed(true),
    );
  }, [partId]);
  useEffect(load, [load]);
  const now = info?.before.find((b) => b.state !== "closed");
  const times = info?.before.length ?? 0;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {work && (
        <button
          type="button"
          disabled={!info && !failed}
          onClick={() => (info ? setOpen(true) : load())}
          className="press inline-flex min-h-10 items-center gap-2 rounded-lg bg-rose-600 px-3.5 text-sm font-bold text-white shadow-sm hover:bg-rose-500 active:scale-[0.98] disabled:opacity-60 pointer-coarse:min-h-11"
        >
          <Icon name="alert" className="h-4 w-4" />
          <span>{failed ? "Couldn't load. Try again" : "This broke"}</span>
        </button>
      )}
      {times > 0 && <span className="text-sm font-semibold text-rose-600 dark:text-rose-300">{times === 1 ? "Broke once" : `Broke ${times} times`}</span>}
      {now && (
        <Link href={`/robots/${now.robotId}/issues?open=${now.id}`} onClick={onLeave} className="inline-flex min-h-9 items-center text-sm font-semibold text-accent underline-offset-2 hover:underline">
          Open the issue
        </Link>
      )}
      {open && info && (
        <BrokeWindow
          part={info}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            load();
          }}
        />
      )}
    </div>
  );
}
