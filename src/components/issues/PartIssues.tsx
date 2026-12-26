"use client";

import Link from "next/link";
import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { toast } from "@/components/ui/Toaster";
import { read } from "@/lib/reads";
import { BrokeWindow, type BrokePart } from "./BrokeWindow";
import { useIsPlaying } from "./PlayingRobots";

// The part window, on a robot that's playing: how often the part broke, and the issue it's in now.
// This broke itself is in the status menu of a part that's in the robot (BrokeFromStatus; Harel, 2026-12-26).
export function PartIssues({ partId, robotId, onLeave }: { partId: string; robotId: string | null; onLeave: () => void }) {
  return useIsPlaying(robotId) ? <Loaded key={partId} partId={partId} onLeave={onLeave} /> : null;
}

function Loaded({ partId, onLeave }: { partId: string; onLeave: () => void }) {
  const [info, setInfo] = useState<BrokePart | null>(null);
  const load = useCallback(() => {
    read("partIssues", partId).then(setInfo, () => {});
  }, [partId]);
  useEffect(() => {
    load();
    window.addEventListener(ISSUE_OPENED, load);
    return () => window.removeEventListener(ISSUE_OPENED, load);
  }, [load]);
  const now = info?.before.find((b) => b.state !== "closed");
  const times = info?.before.length ?? 0;
  if (!times) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="text-sm font-semibold text-rose-600 dark:text-rose-300">{times === 1 ? "Broke once" : `Broke ${times} times`}</span>
      {now && (
        <Link href={`/robots/${now.robotId}/issues?open=${now.id}`} onClick={onLeave} className="inline-flex min-h-9 items-center text-sm font-semibold text-accent underline-offset-2 hover:underline">
          Open the issue
        </Link>
      )}
    </div>
  );
}

const ISSUE_OPENED = "orbit-issue-opened";

// The status menu's This broke: its window, once what can go in the part's place is read.
export function BrokeFromStatus({ partId, onClose }: { partId: string; onClose: () => void }) {
  const [info, setInfo] = useState<BrokePart | null>(null);
  const done = useEffectEvent((r: BrokePart | null) => {
    if (r) return setInfo(r);
    toast("Couldn't load. Try again", true);
    onClose();
  });
  useEffect(() => {
    let on = true;
    read("partIssues", partId).then(
      (r) => on && done(r),
      () => on && done(null),
    );
    return () => {
      on = false;
    };
  }, [partId]);
  if (!info) return null;
  return (
    <BrokeWindow
      part={info}
      onClose={onClose}
      onSaved={() => {
        window.dispatchEvent(new Event(ISSUE_OPENED));
        onClose();
      }}
    />
  );
}
