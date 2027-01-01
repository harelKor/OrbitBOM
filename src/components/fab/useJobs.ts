"use client";

import { useEffect, useState } from "react";
import type { PartJobs } from "@/lib/drawing/jobs";

const AT_ONCE = 60; // ids in one address
const NONE: Record<string, PartJobs> = {};

// What the parts' drawings ask for, by part; null until it's here, {} when it couldn't be read (the chips
// and lines are a help: nothing waits for them).
export function useJobs(ids: readonly string[]): Record<string, PartJobs> | null {
  const key = [...ids].sort().join();
  const [got, setGot] = useState<{ key: string; jobs: Record<string, PartJobs> } | null>(null);
  useEffect(() => {
    if (!key) return;
    let live = true;
    const all = key.split(",");
    const pages = Array.from({ length: Math.ceil(all.length / AT_ONCE) }, (_, i) => all.slice(i * AT_ONCE, (i + 1) * AT_ONCE));
    Promise.all(pages.map((p) => fetch(`/api/parts/jobs?ids=${p.join()}`).then((r) => (r.ok ? (r.json() as Promise<Record<string, PartJobs>>) : NONE))))
      .catch(() => [NONE])
      .then((list) => live && setGot({ key, jobs: Object.assign({}, ...list) }));
    return () => {
      live = false;
    };
  }, [key]);
  // While more parts are asked about, the ones already read stay.
  return key ? (got?.jobs ?? null) : NONE;
}
