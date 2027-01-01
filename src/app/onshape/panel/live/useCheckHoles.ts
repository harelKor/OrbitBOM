"use client";

import { useState } from "react";
import { oddHoles, type OddHole } from "@/lib/panel/holes";
import type { Ask } from "./useBridge";

export type Checked = { seen: number; parts: number; odd: (OddHole & { name: string })[]; unread: string[] };

// Every hole of the picked part (`only`), or of all the tab's parts: one after the other, as Onshape takes a few seconds
// for a part with many faces. Read through the member's own Onshape page, so none of the team's yearly calls.
// `at`: how far it is, null when it isn't checking.
export function useCheckHoles(ask: Ask, onDone: (c: Checked) => void) {
  const [at, setAt] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  async function run(only: string | null) {
    if (at !== null) return;
    setFailed(false);
    setAt("");
    try {
      const all = await ask("parts");
      const list = only && all.some((p) => p.partId === only) ? all.filter((p) => p.partId === only) : all;
      const out: Checked = { seen: 0, parts: list.length, odd: [], unread: [] };
      for (const [i, p] of list.entries()) {
        setAt(`${i + 1} of ${list.length}`);
        const body = await ask("body", { partId: p.partId }).catch(() => null);
        if (!body) {
          out.unread.push(p.name);
          continue;
        }
        const r = oddHoles(body);
        out.seen += r.seen;
        out.odd.push(...r.odd.map((h) => ({ ...h, name: p.name })));
      }
      onDone(out);
    } catch {
      setFailed(true);
    }
    setAt(null);
  }
  return { at, failed, run };
}
