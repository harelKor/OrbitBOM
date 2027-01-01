"use client";

import { createContext, useContext } from "react";
import type { WiringTick } from "@/lib/data/wiring";
import type { Cable, WiringData } from "@/lib/wiring/types";

// What's picked on the page and in the 3D at once: cables, and the component they were picked by.
export type Picked = { box?: string; cables: string[] } | null;
export type Wired = {
  data: WiringData;
  ticks: Record<string, WiringTick>;
  ticked: ReadonlySet<string>;
  tick: ((keys: string[], on: boolean) => void) | null; // null: only looking
  picked: Picked;
  pick: (p: Picked) => void; // the same one again lets it go
  toStep: (i: number) => void;
};
export const WiringContext = createContext<Wired | null>(null);
export const useWiring = () => useContext(WiringContext)!;
export const isPicked = (picked: Picked, c: Cable) => !!picked && !picked.box && picked.cables.length === 1 && picked.cables[0] === c.id;
