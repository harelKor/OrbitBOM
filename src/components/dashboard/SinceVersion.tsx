"use client";

import { useEffect, useRef, useState } from "react";
import { PopupMenu } from "@/components/ui/PopupMenu";
import { geometrySig, loadStudioShapes, partIdOf } from "@/components/versions/studioShapes";
import { diffVersions, idsSince, OLD, type VersionChange } from "@/lib/versions/versionDiff";
import type { ViewerModel } from "./ModelCanvas";

// "Since BOM V…" on a system page's 3D view (Harel, 2026-12-31): what changed since one of the
// system's BOM versions, coloured on the model the page shows. The older version is drawn from its
// kept snapshot (the CAD page's version route, no Onshape calls) and compared in the browser as the
// CAD page's versions are (versionDiff.ts); only the Part Studio files whose part may have changed
// shape are read, from the browser's cache when the viewer drew them. Off by default.

// The CAD page's version colours (ReviewScreen's COMPARE).
export const SINCE = { shape: "#f59e0b", props: "#38bdf8", added: "#22c55e", same: "#d5d9e1" };

export type BomVersionPick = { id: string; label: string; ref: { wvm: "v" | "m"; wvmid: string } | null; current: boolean };
type VersionAnswer = { state: "ready"; model: ViewerModel & { keys: string[]; names: Record<string, string> } } | { state: "missing" } | { state: "error"; error: string };
export type Since =
  | { state: "loading"; label: string }
  | { state: "ready"; label: string; colors: Map<string, string>; added: number; changed: number; moved: number; removed: number }
  | { state: "failed"; label: string; text: string };

export function useSince(robotId: string, systemId: string | undefined, model: ViewerModel | null | undefined, names: Map<string, string>, pick: BomVersionPick | null): Since | null {
  const [since, setSince] = useState<Since | null>(null);
  const namesRef = useRef(names);
  useEffect(() => {
    namesRef.current = names;
  });
  const ref = pick?.ref;
  const label = pick?.label ?? "";
  useEffect(() => {
    if (!systemId || !model || !ref) return;
    let live = true;
    let stop = () => {};
    const done = (s: Since) => live && setSince(s);
    void Promise.resolve().then(() => done({ state: "loading", label }));
    void (async () => {
      const res = await fetch(`/api/robots/${robotId}/model/version?${new URLSearchParams({ e: `${systemId}|${ref.wvm}|${ref.wvmid}` })}`);
      const answer = (await res.json().catch(() => ({ state: "error", error: `The version couldn't load (${res.status}).` }))) as VersionAnswer;
      if (!live) return;
      if (answer.state === "missing") return done({ state: "failed", label, text: "That version's 3D model isn't kept, so it can't be compared." });
      if (answer.state !== "ready") return done({ state: "failed", label, text: answer.error });
      const old = answer.model;
      // The two as one model, the older one's parts under OLD keys (as the CAD page draws them).
      const base = model.studios.length;
      const keys = [...(model.keys ?? model.studios.map(() => null)), ...old.keys].map((k) => k ?? "");
      const studios = [...model.studios, ...old.studios];
      const placements = [...model.placements.map((p) => ({ s: p.s, k: p.k, t: p.t, m: p.m })), ...old.placements.map((p) => ({ s: p.s + base, k: OLD + p.k, t: p.t, m: undefined }))];
      // Parts on both sides in other files: their shapes decide (another part of the file may be what moved).
      const first = new Map<string, (typeof placements)[number]>();
      for (const p of placements) if (!first.has(p.k)) first.set(p.k, p);
      const allNames = { ...old.names, ...Object.fromEntries(namesRef.current) };
      const wasKey = new Map([...idsSince(placements, allNames)].map(([was, now]) => [now, was])); // a part Onshape gave another id since
      const olderOf = (k: string) => first.get(OLD + (wasKey.get(k) ?? k));
      const ask = [...first.values()].filter((p) => !p.k.startsWith(OLD) && olderOf(p.k) && keys[p.s] !== keys[olderOf(p.k)!.s]);
      const need = new Set(ask.flatMap((p) => [p.s, olderOf(p.k)!.s]));
      const load = loadStudioShapes([...need].flatMap((s) => (studios[s] ? [{ s, url: studios[s]!, key: keys[s] || null }] : [])));
      stop = load.stop;
      const shapes = await load.done;
      if (!live) return;
      const shapeSig = (k: string) => {
        const p = first.get(k);
        const g = p && shapes.get(p.s)?.get(partIdOf(k.startsWith(OLD) ? k.slice(OLD.length) : k, p.m));
        return g ? geometrySig(g) : null;
      };
      const changes = new Map<string, VersionChange>(diffVersions({ keys, placements }, allNames, shapeSig).map((c) => [c.key, c]));
      const colors = new Map<string, string>();
      let [added, changed, moved, removed] = [0, 0, 0, 0];
      for (const c of changes.values()) {
        if (c.change === "added") added++;
        else if (c.change === "removed") removed++;
        else if (c.geometry || c.count) changed++;
        else moved++;
      }
      for (const p of model.placements) {
        const c = changes.get(p.k);
        // A new shape or a new number of copies is a change; copies only elsewhere, a move.
        colors.set(p.k, !c ? SINCE.same : c.change === "added" ? SINCE.added : c.geometry || c.count ? SINCE.shape : SINCE.props);
      }
      done({ state: "ready", label, colors, added, changed, moved, removed });
    })().catch(() => done({ state: "failed", label, text: "The version couldn't load." }));
    return () => {
      live = false;
      stop();
      setSince(null);
    };
    // The model and the version picked decide it; names only label the changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [robotId, systemId, model, ref?.wvm, ref?.wvmid]);
  return pick ? since : null;
}

// The picker beside the view's other buttons: the system's BOM versions, read when it's pressed.
export function SincePicker({ systemId, pick, onPick }: { systemId: string; pick: BomVersionPick | null; onPick: (p: BomVersionPick | null) => void }) {
  const [list, setList] = useState<BomVersionPick[] | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const open = async (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    let versions = list;
    if (!versions) {
      setLoading(true);
      const res = await fetch(`/api/systems/${systemId}/bom-versions`).catch(() => null);
      const body = res?.ok ? ((await res.json().catch(() => null)) as { versions: BomVersionPick[] } | null) : null;
      setLoading(false);
      // The current version is what the view shows: nothing changed since it.
      versions = (body?.versions ?? []).filter((v) => v.ref && !v.current);
      setList(versions);
    }
    setMenu({ x: r.left, y: r.bottom + 4 });
  };
  return (
    <>
      <button
        type="button"
        onClick={(e) => void open(e.currentTarget)}
        disabled={loading}
        aria-haspopup="menu"
        className={`btn h-8 text-xs active:scale-[0.98] pointer-coarse:min-h-9 ${pick ? "border-accent text-accent" : ""}`}
        title="Colour what changed since a BOM version"
      >
        {pick ? `Since BOM ${pick.label}` : "Since BOM…"}
      </button>
      {menu && (
        <PopupMenu
          x={menu.x}
          y={menu.y}
          label="Since BOM version"
          title={list?.length ? "Colour what changed since" : "No older BOM version with a kept 3D model"}
          groups={[[...(pick ? [{ label: "Off", run: () => onPick(null) }] : [])], (list ?? []).map((v) => ({ label: `Since BOM ${v.label}`, run: () => onPick(v) }))]}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  );
}

// Its legend, in place of the status colours'.
export function SinceLegend({ since }: { since: Since }) {
  if (since.state === "loading") return <span>{`Comparing with BOM ${since.label}…`}</span>;
  if (since.state === "failed") return <span>{since.text}</span>;
  const dots: [string, string, number][] = [
    [SINCE.added, "Added", since.added],
    [SINCE.shape, "Changed", since.changed],
    [SINCE.props, "Moved", since.moved],
  ];
  return (
    <>
      {dots.map(([c, text, n]) => (
        <span key={text} className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: c }} />
          <span>{text}</span> <span className="tabular-nums">{n}</span>
        </span>
      ))}
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full" style={{ background: SINCE.same }} />
        Same
      </span>
      {since.removed > 0 && <span className="tabular-nums">{`${since.removed} removed`}</span>}
    </>
  );
}
