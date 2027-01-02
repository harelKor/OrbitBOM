"use client";

import { useEffect, useState } from "react";
import type { SceneTools } from "@/components/dashboard/ModelCanvas";
import { Icon } from "@/components/ui/Icon";

// On a system's or sub-assembly's whole view: moves what the mechanism moves, there and back, the way
// Onshape's mates let it. Nothing when the CAD has no moving mate here.
export function MoveIt({ tools, className = "bottom-3" }: { tools: SceneTools | null; className?: string }) {
  const [mates, setMates] = useState<ReturnType<SceneTools["matesList"]>>([]);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!tools) return;
    let off = false;
    void tools.whenLoaded().then(() => !off && setMates(tools.matesList()));
    return () => {
      off = true;
    };
  }, [tools]);
  useEffect(() => {
    const mate = mates[0];
    if (!playing || !tools || !mate) return;
    const [lo, hi] = mate.limits ?? (mate.dof === "turn" ? [0, 0.8] : [0, 0.05]);
    const rest = tools.matesNow();
    const long = 5000;
    const began = performance.now();
    let frame = 0;
    const put = (v: number) => tools.setMates({ ...rest, [mate.id]: mate.dof === "turn" ? [v, 0] : [0, v] });
    const run = (now: number) => {
      const t = Math.min(1, (now - began) / long);
      // From where it rests to one end, to the other, and back.
      const s = Math.sin(t * 2 * Math.PI);
      put(s >= 0 ? s * hi : -s * lo);
      if (t < 1) frame = requestAnimationFrame(run);
      else {
        tools.setMates(rest);
        setPlaying(false);
      }
    };
    frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }, [playing, mates, tools]);
  if (!mates.length) return null;
  return (
    <button className={`btn absolute ${className} left-1/2 z-10 h-10 -translate-x-1/2 px-4 text-sm shadow-sm`} onClick={() => setPlaying(true)} disabled={playing} title="See how it moves">
      <Icon name="play" className="h-4 w-4" /> Move it
    </button>
  );
}
