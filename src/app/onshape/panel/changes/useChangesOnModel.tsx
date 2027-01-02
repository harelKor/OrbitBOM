"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { OnModel } from "@/components/versions/onModel";
import { COLOR, counts, drawnChanges, itemsOf, OLD, pairItems, type Change, type Copy, type Role } from "@/lib/panel/changesDrawn";
import { pairKey } from "@/lib/check/types";
import { boxOf, joined, lookAt } from "@/lib/panel/near";
import { copyOf, Layer } from "../live/overlay";
import type { Bridge } from "../live/useBridge";
import type { Scene } from "./useScene";

const WORD: Record<Role, string> = { added: "New", changed: "Changed shape", moved: "Moved", removed: "Removed" };
const PICKS = 20;

// The changes of an update on Onshape's own model, and what the list beside it does there.
export function useChangesOnModel(b: Bridge, eid: string, scene: Scene | null, changes: Change[], together: boolean): { model: Omit<OnModel, "me">; legend: React.ReactNode } {
  const { ask, tell, shown } = b;
  const [open, setOpen] = useState<string | null>(null);
  const [mix, setMix] = useState(1);
  const [pair, setPair] = useState<[string, string] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const drawn = useMemo(() => (scene ? drawnChanges(scene.old, scene.now, changes, together) : []), [scene, changes, together]);

  const [layer] = useState(() => new Layer(tell, "changes"));
  useEffect(() => layer.forget(), [layer, shown]); // the window was closed meanwhile: all of it goes again
  useEffect(() => {
    if (!scene) return;
    const items = pair ? pairItems(drawn, ...pair) : itemsOf(drawn, { open, mix });
    const id = requestAnimationFrame(() => layer.draw(eid, items, (x) => ((k) => k && copyOf(x, k))(scene.shapes.get(x))));
    return () => cancelAnimationFrame(id);
  }, [layer, eid, scene, drawn, open, mix, pair, shown]);
  useEffect(() => () => layer.clear(), [layer]);

  // The camera on these copies, and those Onshape has picked there.
  const show = useCallback(
    (list: Copy[], pick: Copy[]) => {
      const box = scene && joined(list.flatMap((c) => ((k) => (k ? [boxOf(k.positions, c.t)] : []))(c.shape ? scene.shapes.get(c.shape) : undefined)));
      setFailed(null);
      void (async () => {
        await ask("select", { items: pick.slice(0, PICKS).map((c) => (c.path ? { key: c.key, path: c.path } : { key: c.key })) });
        if (box) await ask("look", { to: lookAt(box) });
      })().catch((e: unknown) => setFailed(e instanceof Error ? e.message : "Onshape didn't answer."));
    },
    [ask, scene],
  );
  const onOpen = (id: string | null) => {
    setPair(null);
    setOpen(id);
    setMix(1);
    if (id === null) return void ask("select", { items: [] }).catch(() => {});
    const mine = drawn.filter((d) => d.id === id);
    const hit = mine.some((d) => d.role) ? mine.filter((d) => d.role) : mine;
    // By key Onshape picks every copy at once; with paths, just the ones it's about.
    const now = hit.filter((d) => d.side === "now").map((d) => d.copy);
    show(hit.map((d) => d.copy), now.some((c) => c.path) ? now : now.slice(0, 1));
  };
  const showCopies = (list: Copy[]) => {
    setPair(null);
    setOpen(null);
    if (!list.length) return setFailed("This part isn't in the open tab.");
    const seen = new Set<string>();
    show(list, list.filter((c) => c.path || (!seen.has(c.key) && seen.add(c.key))));
  };
  const plain = (n: string | null) => (n ?? "").replace(/ <\d+>$/, "").trim();

  const mine = drawn.filter((d) => d.id === open);
  const fades = mine.some((d) => d.was && d.copy.shape) && mine.some((d) => d.side === "now" && d.role && d.copy.shape);
  const view = (
    <div className="space-y-2">
      {!scene ? (
        <p className="text-xs text-muted">Reading its 3D…</p>
      ) : !mine.some((d) => d.copy.shape) ? (
        <p className="text-xs text-muted">There&apos;s no 3D of this part in the open tab to show.</p>
      ) : fades ? (
        <label className="flex items-center gap-2 text-xs">
          <button type="button" onClick={() => setMix(0)} className="font-semibold" style={{ color: OLD }}>
            Before
          </button>
          <input type="range" min={0} max={1} step={0.02} value={mix} onChange={(e) => setMix(Number(e.target.value))} className="min-w-0 flex-1 accent-[var(--color-accent)]" aria-label="Before or after" />
          <button type="button" onClick={() => setMix(1)} className="font-semibold text-fg">
            After
          </button>
        </label>
      ) : mine.every((d) => d.side === "old") ? (
        <p className="text-xs text-muted">Red: where it was.</p>
      ) : null}
      {failed && <p className="text-xs text-bad">{failed}</p>}
    </div>
  );

  const n = counts(drawn);
  const roles = (["added", "changed", "moved", "removed"] as const).filter((r) => n[r]);
  const missing = scene && scene.missing > 0 && (scene.missing === 1 ? "1 part has no 3D to show." : `${scene.missing} parts have no 3D to show.`);
  const showAll = (open || pair) && (
    <button type="button" onClick={() => onOpen(null)} className="btn ms-auto h-7 px-2 text-xs active:scale-[0.98]">
      Show all
    </button>
  );
  return {
    model: {
      open,
      onOpen,
      view,
      pair: pair && pairKey(...pair),
      head: showAll,
      note: (missing || (failed && !open)) && (
        <>
          {missing && <p className="text-xs text-muted">{missing}</p>}
          {failed && !open && <p className="text-xs text-bad">{failed}</p>}
        </>
      ),
      clash: (c) => {
        setOpen(null);
        setPair([c.a, c.b]);
        setFailed(null);
        void ask("look", { to: { at: [c.at[0], c.at[1], c.at[2]], half: 60 } }).catch((e: unknown) => setFailed(e instanceof Error ? e.message : "Onshape didn't answer."));
      },
      name: (name) => {
        const all = scene?.now ?? [];
        const byName = all.filter((c) => plain(c.name) === plain(name));
        // The kept model has one name for every length of a standard screw.
        const keys = new Set(changes.filter((c) => plain(c.name) === plain(name)).map((c) => c.key));
        showCopies(byName.length ? byName : all.filter((c) => keys.has(c.key)));
      },
      part: (key) => showCopies((scene?.now ?? []).filter((c) => c.key === key).concat((scene?.old ?? []).filter((c) => c.key === key && !scene!.now.some((x) => x.key === key)))),
    },
    legend: (
      <div className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {roles.map((r) => (
          <span key={r} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: COLOR[r] }} />
            {WORD[r]}
          </span>
        ))}
        {showAll}
        {missing && <span className="basis-full text-muted">{missing}</span>}
        {failed && !open && <span className="basis-full text-bad">{failed}</span>}
      </div>
    ),
  };
}
