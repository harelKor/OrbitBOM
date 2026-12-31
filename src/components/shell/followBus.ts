"use client";

import type { SceneTools } from "@/components/dashboard/ModelCanvas";

// What a followed tab sends besides its page, and where a follower puts it (Harel, 2026-12-31):
// the 3D view of the newest model on screen. Kept outside React: every ModelCanvas says when its
// tools are ready and when it goes, and the newest one still mounted is "the" scene.
const scenes: SceneTools[] = [];

export function sceneReady(tools: SceneTools) {
  scenes.push(tools);
  return () => {
    const i = scenes.lastIndexOf(tools);
    if (i >= 0) scenes.splice(i, 1);
  };
}

export const currentScene = (): SceneTools | null => scenes.at(-1) ?? null;
