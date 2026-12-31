"use client";

import { statusText } from "@/config/statuses";
import { OPEN_3D_EVENT, OPEN_3D_HASH, type Open3dDetail } from "./open3d";
import { CALL_COSTS, costHint } from "@/config/callCosts";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { StatusCount } from "@/lib/stats";
import { Icon } from "@/components/ui/Icon";
import { Segmented } from "@/components/ui/Segmented";
import { buildModel } from "@/components/viewer/buildModel";
import type { drawPictures as Draw } from "@/components/viewer/pictures";
import { MeasureBox } from "@/components/viewer/MeasureBox";
import { openInOnshape } from "@/lib/onshape/partLink";
import type { PageMenu, ViewerMode, ViewerModel } from "./ModelCanvas";
import { useMeasurePicks } from "./useMeasurePicks";
import { SinceLegend, SincePicker, useSince, type BomVersionPick } from "./SinceVersion";
import {
  BULK_ASK_EVENT,
  BULK_SELECTION_EVENT,
  BULK_TOGGLE_EVENT,
  NAMING_GRAPH_EVENT,
  type NamingGraphDetail,
  ISOLATE_PARTS_EVENT,
  type IsolatePartsDetail,
  NAMING_DOCK_EVENT,
  namingDock,
  namingMenu,
  type NamingDockDetail,
  MODEL_STALE_EVENT,
  OPEN_PART_EVENT,
  OPEN_PART_PENDING,
  type BulkSelectionDetail,
  type BulkToggleDetail,
  type ModelStaleDetail,
  type OpenPartDetail,
} from "./modelEvents";

// It brings three.js: loaded when there are pictures to draw, not with the page.
const drawPictures: typeof Draw = async (...args) => (await import("@/components/viewer/pictures")).drawPictures(...args);
const ModelCanvas = dynamic(() => import("./ModelCanvas").then((m) => m.ModelCanvas), { ssr: false });

// A BOM part as the viewer knows it: its key in the model, status colour, and where its card is.
// `onshape`: the part in Onshape at its system's BOM version (the 3D menu's Open in Onshape).
export type ViewerPart = { key: string; color: string; id: string; systemId: string; name: string; fab: boolean; onshape?: string };

// The robot dashboard's progress, shown over the 3D view in Status (Harel, 2026-12-19: it replaced
// the Status box on the dashboard's left): the whole robot, then each machine with its page.
export type ViewerProgress = { percent: number; done: number; total: number; machines: { id: string; name: string; done: number; total: number; percent: number; href: string }[] };

// The 3D robot stage. The model is built from the systems' Onshape assemblies on demand
// (Edit mode's Update 3D model) and kept in R2; viewing it costs no Onshape calls. On the page it
// sits in a thin outline on the page's own background that glows on hover, and a click beside the
// model (not on a part, which picks it, nor a drag, which turns it) opens it large over the page, leaving the side panels and a
// margin of background (Harel, 2026-11-07). No Subsystems panel (Harel, 2026-11-18). On a system page
// (systemId) it shows only that subsystem. A click on a part highlights it; a second click on it
// opens its details window over the viewer, which stays as it is behind it (from a page without the
// part's card, it goes to the system page and opens it there). (Locate opens a part's own window
// from its card: PartStage.)
export function RobotViewer({
  robotId,
  systemId,
  statuses,
  parts,
  builtAt,
  hasAssembly,
  edit,
  progress,
}: {
  robotId: string;
  systemId?: string;
  statuses: StatusCount[];
  parts: ViewerPart[]; // BOM parts by Onshape identity
  builtAt: string | null;
  hasAssembly: boolean;
  edit: boolean;
  progress?: ViewerProgress;
}) {
  // The BOM pages show the Final model only: the Basepart is the CAD page's (Harel, 2026-11-13).
  // CAD: parts look as Onshape draws them, no status colour at all (Harel, 2026-12-17; was a light
  // wash of it, 2026-11-13). Status: every part see-through in its status colour, the slider setting how much;
  // parts with a status a little clearer than the rest (Harel, 2026-11-17). Both kept per device.
  const [view, setView] = useStored<"cad" | "status">(VIEW_KEY, "cad", (v) => (v === "status" ? "status" : v === "cad" ? "cad" : null));
  const [opacity, setOpacity] = useStored(OPACITY_KEY, 0.5, (v) => {
    const n = Number(v);
    return v !== null && Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : null;
  });
  const colors: ViewerMode = view === "status" ? "status" : "cad";
  const router = useRouter();
  const [large, setLarge] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [version, setVersion] = useState(builtAt);
  // undefined while loading, null when there is no model to show.
  const [model, setModel] = useState<ViewerModel | null | undefined>(version ? undefined : null);
  // The model file couldn't be fetched: Retry, not "press Update 3D model" (that spends Onshape
  // calls on a model that exists).
  const [fetchFailed, setFetchFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [building, setBuilding] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const colorMap = useMemo(() => new Map(parts.map((p) => [p.key, p.color])), [parts]);
  const legend = statuses.filter((s) => s.count > 0);
  const onLocated = useCallback(() => {}, []);
  const partByKey = useMemo(() => new Map(parts.map((p) => [p.key, p])), [parts]);
  const nameByKey = useMemo(() => new Map(parts.map((p) => [p.key, p.name])), [parts]);
  // The page's Bulk edit selection (part ids), while it's on: drawn in green, and a click on a
  // part adds it or takes it out instead of picking it (Harel, 2026-11-10).
  const [bulk, setBulk] = useState<string[] | null>(null);
  const [focus, setFocus] = useState<string[] | null>(null); // the Naming panel's pressed part or section
  useEffect(() => {
    const onBulk = (e: Event) => {
      const { ids, focus } = (e as CustomEvent<BulkSelectionDetail>).detail;
      setBulk(ids);
      setFocus(ids && focus?.length ? focus : null);
      if (ids) setSelected(null);
    };
    window.addEventListener(BULK_SELECTION_EVENT, onBulk);
    window.dispatchEvent(new Event(BULK_ASK_EVENT)); // Bulk edit may be on already
    return () => window.removeEventListener(BULK_SELECTION_EVENT, onBulk);
  }, []);
  const bulkKeys = useMemo(() => {
    if (!bulk) return null;
    const keyOf = new Map(parts.map((p) => [p.id, p.key]));
    return bulk.flatMap((id) => keyOf.get(id) ?? []);
  }, [bulk, parts]);
  const focusKeys = useMemo(() => {
    if (!focus) return null;
    const keyOf = new Map(parts.map((p) => [p.id, p.key]));
    return focus.flatMap((id) => keyOf.get(id) ?? []);
  }, [focus, parts]);
  // Points, edges and faces pick and measure as on the CAD page; Bulk edit takes whole parts.
  const picks = useMeasurePicks(!bulk);
  // Docked in the Naming window (modelEvents NAMING_DOCK_EVENT): the same view moves over the
  // window's 3D pane, so the model isn't loaded twice. Sections: each part in its section's colour, the rest
  // faded; CAD: Onshape's colours. Picked cards are lit orange (focusKeys), as undocked.
  const [dock, setDock] = useState<NamingDockDetail>(null);
  useEffect(() => {
    const onDock = (e: Event) => setDock((e as CustomEvent<NamingDockDetail>).detail);
    window.addEventListener(NAMING_DOCK_EVENT, onDock);
    // The panel may be open already (this view mounted later).
    if (namingDock()) window.dispatchEvent(new CustomEvent<NamingDockDetail>(NAMING_DOCK_EVENT, { detail: namingDock() }));
    return () => window.removeEventListener(NAMING_DOCK_EVENT, onDock);
  }, []);
  const docked = !!dock && !large;
  const [dockView, setDockView] = useState<"sections" | "cad">("sections");
  const sectionColors = useMemo(() => (dock ? new Map(parts.map((p) => [p.key, dock.colors[p.id] ?? UNNAMED])) : null), [dock, parts]);
  const bySection = docked && dockView === "sections";
  // A system page's "Since BOM V…" (Harel, 2026-12-31): off by default; its colours over the view's own
  // while on, and turning it off brings them back.
  const [sincePick, setSincePick] = useState<BomVersionPick | null>(null);
  const since = useSince(robotId, systemId, model, nameByKey, docked ? null : sincePick);
  const sinceColors = since?.state === "ready" ? since.colors : null;
  // The Naming panel's Suggest asks how the parts sit together (plan/part-naming.md): read here,
  // where the meshes are, in the browser.
  const pickTools = picks.tools;
  useEffect(() => {
    if (!pickTools) return;
    const onAsk = (e: Event) => {
      const d = (e as CustomEvent<NamingGraphDetail>).detail;
      if (d.taken) return;
      d.taken = true;
      void import("@/components/naming/graph")
        .then(({ namingGraph }) => namingGraph(pickTools, partByKey, d.partIds, d.progress))
        .then(d.resolve, () => d.resolve(null));
    };
    window.addEventListener(NAMING_GRAPH_EVENT, onAsk);
    return () => window.removeEventListener(NAMING_GRAPH_EVENT, onAsk);
  }, [pickTools, partByKey]);
  // Phones: the isolate popup takes the Done box's corner while it shows (Harel, 2026-12-24).
  const [isolating, setIsolating] = useState(false);
  const onIsolated = useCallback((keys: string[] | null) => setIsolating(!!keys), []);
  // The Naming panel's Isolate: its picked cards' parts, as the menu's Isolate would.
  useEffect(() => {
    if (!pickTools) return;
    const onIsolate = (e: Event) => {
      const d = (e as CustomEvent<IsolatePartsDetail>).detail;
      const wanted = new Set(d.partIds);
      const keys = parts.filter((p) => wanted.has(p.id)).map((p) => p.key);
      if (d.taken || !keys.length) return;
      d.taken = true;
      pickTools.isolate(keys);
    };
    window.addEventListener(ISOLATE_PARTS_EVENT, onIsolate);
    return () => window.removeEventListener(ISOLATE_PARTS_EVENT, onIsolate);
  }, [pickTools, parts]);
  const lastTap = useRef(0); // a left click on the canvas, to tell it from a pick cleared by code
  const ctrlTap = useRef(false); // that click had Ctrl (or ⌘) held: the Naming window unpicks
  const openLarge = () => setLarge(true);
  // The BOM's right-click menu asks for this view large (open3d.ts): the system page's view answers
  // "system", the robot dashboard's "robot"; a page opened with #3d opens it at once.
  useEffect(() => {
    const onAsk = (e: Event) => {
      const { scope } = (e as CustomEvent<Open3dDetail>).detail;
      if ((scope === "system") !== !!systemId) return;
      e.preventDefault();
      setLarge(true);
    };
    window.addEventListener(OPEN_3D_EVENT, onAsk);
    if (window.location.hash === OPEN_3D_HASH) {
      history.replaceState(history.state, "", window.location.pathname + window.location.search);
      // After this render: the page has only just opened.
      requestAnimationFrame(() => setLarge(true));
    }
    return () => window.removeEventListener(OPEN_3D_EVENT, onAsk);
  }, [systemId]);
  // A click picks a point, edge or face (its part is `selected`: the newest pick's); Open part and
  // Open system are in the right-click / long-press menu, as on CAD (Harel, 2026-11-17). With
  // nothing picked, a click beside the small model opens it large (Harel, 2026-11-07).
  const onPick = (key: string | null) => {
    if (bulk) {
      const part = key ? partByKey.get(key) : undefined;
      // Only a real click: turning Bulk edit on drops the measure picks, which reports an empty
      // pick, and that opened the view large by itself (Harel, 2026-11-21).
      const tapped = performance.now() - lastTap.current < 500;
      if (part) window.dispatchEvent(new CustomEvent<BulkToggleDetail>(BULK_TOGGLE_EVENT, { detail: { partId: part.id, ctrl: ctrlTap.current } }));
      // Docked in the Naming window, empty space drops its picks and never opens the view large
      // (Harel, 2026-12-22).
      else if (!key && docked) {
        if (tapped) window.dispatchEvent(new CustomEvent<BulkToggleDetail>(BULK_TOGGLE_EVENT, { detail: { partId: null } }));
      } else if (!key && !large && tapped) openLarge();
      return;
    }
    if (!key && !selected && !large && performance.now() - lastTap.current < 500) openLarge();
    setSelected(key);
  };
  // Box select in the 3D view while Bulk edit is on adds the boxed parts' rows (Harel, 2026-11-17).
  const onBox = (keys: string[], drop: boolean) => {
    for (const key of keys) {
      const part = partByKey.get(key);
      if (part) window.dispatchEvent(new CustomEvent<BulkToggleDetail>(BULK_TOGGLE_EVENT, { detail: { partId: part.id, set: !drop } }));
    }
  };
  const pageMenu: PageMenu = (keys) => {
    const found = [...new Set(keys)].flatMap((k) => partByKey.get(k) ?? []);
    const one = found.length === 1 ? found[0] : undefined;
    const systems = new Set(found.map((p) => p.systemId));
    const system = systems.size === 1 ? [...systems][0] : null;
    // Docked in the Naming window: its Move to / Remove, on parts in it or not yet.
    const naming = docked ? namingMenu() : null;
    if (naming && found.length) return naming(found.map((p) => p.id));
    return [
      ...(one ? [{ label: "Open part", run: () => onOpen(one.key) }] : []),
      // The BOM's version in Onshape, not the workspace (Harel, 2026-11-19).
      ...(one?.onshape ? [openInOnshape(one.onshape)] : []),
      // Not on the system's own page: it's already there.
      ...(system && system !== systemId
        ? [
            {
              label: "Open system",
              run: () => {
                setLarge(false);
                router.push(`/robots/${robotId}/systems/${system}`);
              },
            },
          ]
        : []),
    ];
  };
  const onOpen = (key: string) => {
    const part = partByKey.get(key);
    if (!part) return; // placed in CAD but not on the BOM
    const detail: OpenPartDetail = { partId: part.id, taken: false };
    window.dispatchEvent(new CustomEvent(OPEN_PART_EVENT, { detail }));
    if (detail.taken) return;
    try {
      sessionStorage.setItem(OPEN_PART_PENDING, part.id);
    } catch {}
    setLarge(false);
    router.push(`/robots/${robotId}/systems/${part.systemId}#part-${part.id}`);
  };
  const groups = useMemo(() => model?.groups ?? [], [model]);
  // A system page draws only the groups its system is in.
  const ownGroups = useMemo(
    () => (systemId ? groups.flatMap((g, i) => (g.systemIds.includes(systemId) ? [i] : [])) : null),
    [groups, systemId],
  );
  const hidden = useMemo(
    () => (ownGroups ? new Set(groups.map((_, i) => i).filter((i) => !ownGroups.includes(i))) : new Set<number>()),
    [ownGroups, groups],
  );

  // Esc first drops the picks, then closes the large view (Harel, 2026-11-07). Not while a
  // window is open over it: that Esc is the window's.
  const { picked, clear: clearPicks } = picks;
  useEffect(() => {
    if (!large && !picked) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open]")) return;
      e.preventDefault(); // used here, so the shell doesn't also collapse a side column
      if (picked) clearPicks();
      else setLarge(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [large, picked, clearPicks]);

  useEffect(() => {
    if (!version) return;
    let cancelled = false;
    // The BOM model: each system as its BOM version has it (Harel, 2026-11-18). The whole robot is
    // spread: a Prototypes entry's standalone prototypes stand beside its mains (Harel, 2026-12-20).
    fetch(`/api/robots/${robotId}/model?model=bom${systemId ? `&system=${systemId}` : "&spread=1&inuse=1"}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { model: ViewerModel | null }) => {
        if (cancelled) return;
        setModel(d?.model ?? null);
        setFetchFailed(false);
      })
      .catch(() => !cancelled && setFetchFailed(true));
    return () => {
      cancelled = true;
    };
  }, [robotId, systemId, version, attempt]);

  const buildRef = useRef(build);
  useEffect(() => {
    buildRef.current = build;
  });
  useEffect(() => {
    const onStale = (e: Event) => {
      const detail = (e as CustomEvent<ModelStaleDetail | undefined>).detail;
      if (detail) detail.taken = true;
      void buildRef.current().finally(() => detail?.resolve());
    };
    window.addEventListener(MODEL_STALE_EVENT, onStale);
    return () => window.removeEventListener(MODEL_STALE_EVENT, onStale);
  }, []);

  // While pictures are stored, the page shows them every few seconds instead of all at the end.
  const lastRefresh = useRef(0);
  function refreshSoon() {
    if (performance.now() - lastRefresh.current < 4000) return;
    lastRefresh.current = performance.now();
    router.refresh();
  }

  async function build() {
    setMessage(null);
    setBuilding("Checking Onshape…");
    try {
      const r = await buildModel(robotId, setBuilding);
      if (!r.ok) return setMessage({ text: r.error, error: true });
      const calls = r.calls;
      setMessage({
        text: r.unchanged
          ? `The 3D model is up to date (${calls} Onshape call${calls === 1 ? "" : "s"}).`
          : `3D model updated: ${r.parts} parts (${calls} Onshape calls).`,
      });
      if (!r.unchanged) setVersion(new Date().toISOString());
      // The pictures the new model changed, drawn from it (no Onshape calls).
      setBuilding("Drawing the pictures…");
      if (await drawPictures(robotId, systemId, undefined, { onStored: refreshSoon })) router.refresh();
    } finally {
      setBuilding(null);
    }
  }

  // Pictures still missing (a model built on the server, like a first sync from the Onshape
  // panel), drawn once per page by a CAD member's browser, quietly.
  const pictured = useRef(false);
  useEffect(() => {
    if (!edit || !model || pictured.current) return;
    pictured.current = true;
    void drawPictures(robotId, systemId, undefined, { onStored: refreshSoon }).then((n) => n && router.refresh());
    // refreshSoon only calls the router.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit, model, robotId, systemId, router]);

  return (
    <>
      {large && (
        <button
          aria-label="Back to the dashboard"
          onClick={() => setLarge(false)}
          className="fixed inset-y-0 right-[var(--shell-right)] left-[var(--shell-left)] z-[29] cursor-default modal-backdrop"
        />
      )}
      {/* Its place on the page while it's docked in the Naming window. */}
      {docked && <div className="stage-frame flex min-h-80 flex-1 items-center justify-center p-6 text-center text-sm text-muted">{dock?.plain ? "The 3D view is in the Set up window." : "The 3D view is in the Naming window."}</div>}
      <section
        id="viewer"
        tabIndex={large || docked ? undefined : 0}
        aria-label={large ? undefined : docked ? "3D view" : "3D view: open large"}
        title={large || docked ? undefined : "Open large"}
        style={docked ? { left: dock.rect.left, top: dock.rect.top, width: dock.rect.width, height: dock.rect.height } : undefined}
        onPointerDownCapture={(e) => {
          ctrlTap.current = e.ctrlKey || e.metaKey;
        }}
        onPointerUpCapture={(e) => {
          if (e.button === 0 && (e.target as HTMLElement).tagName === "CANVAS") lastTap.current = performance.now();
        }}
        onClick={(e) => {
          // The canvas reports its own clicks (onPick) so a drag can turn the model; the controls
          // keep theirs.
          const target = e.target as HTMLElement;
          if (large || docked || target.tagName === "CANVAS" || target.closest("button, a, input, label, [role=radiogroup], [role=status]")) return;
          if (picked) clearPicks();
          else openLarge();
        }}
        onKeyDown={(e) => {
          if (!large && !docked && e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            openLarge();
          }
        }}
        className={
          docked
            ? "fixed z-[46] flex flex-col overflow-hidden bg-surface"
            : large
            ? "fixed inset-y-6 right-[calc(var(--shell-right)+1.5rem)] left-[calc(var(--shell-left)+1.5rem)] z-30 modal flex flex-col overflow-hidden"
            : "stage-frame stage-glow flex min-h-80 flex-1 cursor-pointer flex-col overflow-hidden"
        }
      >
        <div className={`flex cursor-auto flex-wrap items-center gap-3 ${docked ? "px-3 py-1.5" : "px-4 py-3"} ${large ? "border-b border-line" : ""}`}>
          <Icon name="cube" className="h-4 w-4 text-accent-hover" />
          <h2 className="text-sm font-semibold">{systemId ? "3D View" : "3D Assembly Status View"}</h2>
          {docked ? (
            <div className="ml-auto">
              {model && (
                <Segmented
                  label="Part colours"
                  value={dockView}
                  onChange={setDockView}
                  options={[
                    { value: "sections", label: dock?.plain ? "Parts" : "Sections" },
                    { value: "cad", label: "CAD" },
                  ]}
                />
              )}
            </div>
          ) : (
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {edit && hasAssembly && (
              <button className="btn h-8 text-xs" onClick={build} disabled={!!building} {...costHint(CALL_COSTS.update3d)}>
                {building ?? "Update 3D model"}
              </button>
            )}
            {model && systemId && <SincePicker systemId={systemId} pick={sincePick} onPick={setSincePick} />}
            {model && (
              <Segmented
                label="Part colours"
                value={view}
                onChange={setView}
                options={[
                  { value: "cad", label: "CAD" },
                  { value: "status", label: "Status" },
                ]}
              />
            )}
            {model && view === "status" && !sinceColors && (
              <label className="flex items-center gap-2 text-xs font-semibold text-muted pointer-coarse:min-h-9" title="How see-through the parts are">
                Opacity
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(opacity * 100)}
                  onChange={(e) => setOpacity(Number(e.target.value) / 100)}
                  className="h-1 w-24 cursor-pointer accent-accent pointer-coarse:h-6 sm:w-32"
                  aria-label="Part opacity"
                />
                <span className="w-8 text-right tabular-nums">{Math.round(opacity * 100)}%</span>
              </label>
            )}
            {large && (
              <button
                onClick={() => setLarge(false)}
                className="btn h-8 w-8 justify-center px-0"
                aria-label="Back to the dashboard"
                title="Back to the dashboard (Esc)"
              >
                <Icon name="shrink" />
              </button>
            )}
          </div>
          )}
        </div>
        <div className={`relative flex-1 overflow-hidden ${docked ? "min-h-0" : "min-h-72"}`}>
          {model ? (
            <ModelCanvas
              model={model}
              colors={bySection ? sectionColors! : (sinceColors ?? colorMap)}
              mode={bySection || sinceColors ? "status" : docked ? "cad" : colors}
              locateKey={null}
              onLocated={onLocated}
              hidden={hidden}
              // Docked, the section colours stand for the panel's parts instead of the green.
              selectedKey={docked ? null : bulkKeys}
              focusKeys={focusKeys}
              onPick={onPick}
              onBox={bulk ? onBox : undefined}
              onTools={picks.setTools}
              onMeasure={picks.setMeasured}
              onIsolated={onIsolated}
              menu={pageMenu}
              names={nameByKey}
              cube // the view cube and its menu, as on CAD's pages (Harel, 2026-11-11)
              statusOpacity={bySection || sinceColors ? 0.85 : !docked && view === "status" ? opacity : null}
            />
          ) : (
            <>
              {/* Grid floor in perspective. */}
              <div
                aria-hidden
                className="absolute inset-x-[-50%] bottom-[-10%] h-[70%] [transform:perspective(500px)_rotateX(62deg)] opacity-60"
                style={{
                  backgroundImage:
                    "linear-gradient(rgba(0,0,204,0.14) 1px, transparent 1px), linear-gradient(90deg, rgba(0,0,204,0.14) 1px, transparent 1px)",
                  backgroundSize: "36px 36px",
                  maskImage: "linear-gradient(to top, black 30%, transparent)",
                }}
              />
              <div className="absolute inset-0 flex items-center justify-center p-6 text-center">
                <p className="max-w-72 text-sm text-muted">
                  {fetchFailed ? (
                    <span className="flex flex-col items-center gap-2">
                      The 3D model couldn&apos;t load.
                      <button
                        type="button"
                        className="btn min-h-9 active:scale-[0.98]"
                        onClick={() => {
                          setFetchFailed(false);
                          setAttempt((n) => n + 1);
                        }}
                      >
                        Retry
                      </button>
                    </span>
                  ) : model === undefined
                    ? "Loading the robot…"
                    : !hasAssembly
                      ? edit
                        ? "Link this robot's systems to their Onshape assemblies (from the Onshape panel or a system's gear), then press Update 3D model."
                        : "The robot model shows here once its systems are linked to Onshape."
                      : edit
                        ? "Press Update 3D model to export the robot from Onshape."
                        : "The robot model shows here once it's exported from Onshape by the CAD Team."}
                </p>
              </div>
            </>
          )}
          {bulk ? (
            <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 animate-pop rounded-md border border-accent/40 bg-surface/95 px-3 py-1.5 text-xs font-medium whitespace-nowrap text-fg-2 shadow-sm backdrop-blur">
              {dock?.plain ? "Tap a part to see its row" : docked ? "Tap parts to add and pick them, again to open one" : "Bulk edit: tap parts to select them"}
            </div>
          ) : null}
          {/* Over the colour legend, which stays readable beside it on a wide view. */}
          <div onClick={(e) => e.stopPropagation()} className="cursor-auto">
            <MeasureBox measured={picks.measured} className="bottom-9" />
          </div>
          {model && systemId && !ownGroups?.length && (
            <div className="absolute inset-0 flex items-center justify-center p-6 text-center">
              <p className="max-w-72 rounded-md bg-surface/90 p-3 text-sm text-muted">
                {edit
                  ? "This subsystem isn't in the robot's 3D model yet. Press Update 3D model."
                  : "This subsystem shows here once the robot's 3D model is updated by the CAD Team."}
              </p>
            </div>
          )}
          {message && (
            <div
              role="status"
              // Under the view cube when the model shows.
              className={`absolute ${model ? "top-33" : "top-3"} right-3 max-w-72 animate-pop rounded-md border bg-surface/95 px-3 py-2 text-xs shadow-sm backdrop-blur ${
                message.error ? "border-rose-400/60 text-bad" : "border-line text-fg-2"
              }`}
            >
              {message.text}
            </div>
          )}
          {model && view === "status" && progress && progress.total > 0 && (
            <div onClick={(e) => e.stopPropagation()} className={`absolute top-3 left-3 w-44 cursor-auto rounded-md border border-line bg-surface/85 px-2.5 py-2 text-[0.6875rem] shadow-sm backdrop-blur sm:w-48 ${isolating ? "max-sm:hidden" : ""}`}>
              <div className="flex items-baseline justify-between gap-2 font-semibold text-fg">
                <span>Done</span>
                <span className="tabular-nums">
                  {progress.percent}% <span className="font-normal text-subtle">{progress.done}/{progress.total}</span>
                </span>
              </div>
              {progress.machines.length > 0 && (
                <ul className="mt-1.5 space-y-1 border-t border-line pt-1.5">
                  {progress.machines.map((m) => (
                    <li key={m.id}>
                      <Link href={m.href} className="group block" title={`${m.name}: ${m.done} of ${m.total} done`}>
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="min-w-0 truncate text-fg-2 group-hover:text-fg">{m.name}</span>
                          <span className="shrink-0 text-subtle tabular-nums">
                            {m.done}/{m.total}
                          </span>
                        </span>
                        <span className="mt-0.5 block h-1 overflow-hidden rounded-full bg-raised">
                          <span className="block h-full rounded-full bg-gradient-to-r from-accent to-gold" style={{ width: `${m.percent}%` }} />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {/* Docked in the Naming panel, the section heads' dots are the legend. */}
          {since && !docked ? (
            <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex flex-wrap gap-x-3 gap-y-1 text-[0.6875rem] text-fg-2">
              <SinceLegend since={since} />
            </div>
          ) : legend.length > 0 && !docked && (
            <div
              className={`pointer-events-none absolute right-3 bottom-3 left-3 flex flex-wrap gap-x-3 gap-y-1 text-[0.6875rem] text-fg-2`}
            >
              {legend.map((s) => (
                <span key={s.name} className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                  {statusText(s.name)}
                </span>
              ))}
            </div>
          )}
        </div>
      </section>
    </>
  );
}

// A part not in the Naming panel: the "no status" grey, so the Status look fades it.
const UNNAMED = "#cbd5e1";
const VIEW_KEY = "orbit-bom-3d-view";
const OPACITY_KEY = "orbit-bom-3d-opacity";

// A setting remembered in this browser: the default until it's read after the first render (the
// server can't see it), then the stored one.
function useStored<T>(key: string, initial: T, parse: (v: string | null) => T | null) {
  const [value, set] = useState(initial);
  const parseRef = useRef(parse);
  useEffect(() => {
    try {
      const v = parseRef.current(localStorage.getItem(key));
      if (v !== null) set(v);
    } catch {}
  }, [key]);
  const save = useCallback(
    (v: T) => {
      set(v);
      try {
        localStorage.setItem(key, String(v));
      } catch {}
    },
    [key],
  );
  return [value, save] as const;
}
