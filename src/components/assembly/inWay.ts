"use client";

import { useEffect, useState } from "react";
import type { SceneTools } from "@/components/dashboard/ModelCanvas";
import type { makeBuild } from "@/lib/assembly/check";
import { thereFor, type Scene, type V3 } from "@/lib/assembly/guide";

type Build = { keys: string[]; at: Map<string, number>; build: ReturnType<typeof makeBuild> };
const builds = new WeakMap<SceneTools, Build>();
async function buildOf(tools: SceneTools): Promise<Build> {
  const { makeBuild } = await import("@/lib/assembly/check");
  await tools.whenLoaded();
  const kept = builds.get(tools);
  if (kept) return kept;
  const list = tools.shotCopies();
  const made = { keys: list.map((c) => c.key), at: new Map(list.map((c, i) => [c.key, i])), build: makeBuild(list) };
  builds.set(tools, made);
  return made;
}

// The part each of a picture's movements runs into on its way in, by the movement's path (found by the
// check Claude's drafts go through, lib/assembly/check.ts). Worked out a moment after the last change.
export function useInWay(tools: SceneTools | null, scene: Scene): ReadonlyMap<V3[], string> {
  const [found, setFound] = useState<ReadonlyMap<V3[], string>>(new Map());
  // Words and labels don't change it.
  const what = JSON.stringify([scene.hidden, scene.moves.map((m) => [m.keys, m.path, m.start])]);
  useEffect(() => {
    if (!tools || !scene.moves.length) return;
    let stop = false;
    const timer = setTimeout(async () => {
      const { keys, at, build } = await buildOf(tools);
      const out = new Map<V3[], string>();
      const places = (list: readonly string[]) => list.flatMap((k) => at.get(k) ?? []);
      for (const [i, m] of scene.moves.entries()) {
        if (stop) return;
        const hit = build.inTheWay(places(m.keys), places(thereFor(scene, keys, i)), [...m.path].reverse());
        if (hit) out.set(m.path, keys[hit.by]);
        await new Promise((r) => setTimeout(r)); // the page can answer in between
      }
      if (!stop) setFound(out);
    }, 250);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
    // `what` stands for the scene.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tools, what]);
  return found;
}
