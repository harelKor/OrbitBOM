"use client";

import { createContext, useContext, useMemo } from "react";
import type { ShellRobot } from "@/lib/data/shell";

// The robots in the Playing phase, for the part window: only their parts have This broke, so every
// other part window asks the server nothing (Robot issues, plan/robot-issues.md).
const Ctx = createContext<ReadonlySet<string>>(new Set());

export function PlayingRobots({ robots, children }: { robots: ShellRobot[]; children: React.ReactNode }) {
  const ids = robots.filter((r) => r.phase === "playing").map((r) => r.id).join(" ");
  const value = useMemo(() => new Set(ids ? ids.split(" ") : []), [ids]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const usePlayingRobots = () => useContext(Ctx);

export const useIsPlaying = (robotId: string | null | undefined) => {
  const playing = useContext(Ctx);
  return !!robotId && playing.has(robotId);
};
