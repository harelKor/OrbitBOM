"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { weighWiringPart } from "@/app/(app)/wiring-actions";
import { useWakeLock } from "@/components/assembly/useWakeLock";
import { Badge } from "@/components/ui/Badge";
import { ColumnResizer } from "@/components/ui/ColumnResizer";
import { Segmented } from "@/components/ui/Segmented";
import { toast } from "@/components/ui/Toaster";
import type { WiringPage } from "@/lib/data/wiring";
import { safeAction } from "@/lib/safeAction";
import { nextStep } from "@/lib/wiring/ticks";
import { weighWiring } from "@/lib/wiring/weight";
import { WiringContext, type Picked, type Wired } from "./context";
import { Robot3D, type WiringSource } from "./Robot3D";
import type { WiringScene } from "./scene";
import { BuildTab, CablesTab, MapTab, PartsTab } from "./tabs";
import { TopView } from "./TopView";
import { useTicks } from "./useTicks";

type Tab = "top" | "build" | "cables" | "map" | "parts";
const TABS: { value: Tab; label: string }[] = [
  { value: "top", label: "Top view" },
  { value: "build", label: "Build" },
  { value: "cables", label: "Cables" },
  { value: "map", label: "Map" },
  { value: "parts", label: "Parts" },
];

// The panel's width on a PC, dragged from its edge like the app's other side panels (Harel, 2027-01-01), kept
// on this device. Written straight onto the screen: no React render while dragging.
const WIDTH_KEY = "orbit-wiring-panel-w";
const MIN_W = 280;
const setWidth = (el: HTMLElement | null, w: number | null) => (w ? el?.style.setProperty("--wiring-w", `${w}px`) : el?.style.removeProperty("--wiring-w"));
function PanelEdge({ side }: { side: React.RefObject<HTMLDivElement | null> }) {
  useEffect(() => {
    try {
      const w = Number(localStorage.getItem(WIDTH_KEY));
      if (w) setWidth(side.current, w);
    } catch {} // storage turned off: the normal width
  }, [side]);
  const keep = (w: number | null) => {
    setWidth(side.current, w);
    try {
      if (w) localStorage.setItem(WIDTH_KEY, String(w));
      else localStorage.removeItem(WIDTH_KEY);
    } catch {}
  };
  return (
    <ColumnResizer
      edge="left"
      label="Drag to resize the panel"
      className="max-lg:hidden"
      begin={() => (side.current ? { from: side.current.getBoundingClientRect().width, min: MIN_W, max: Math.max(480, window.innerWidth * 0.65), show: (w) => setWidth(side.current, w) } : null)}
      onDone={keep}
      onReset={() => keep(null)}
    />
  );
}

// A robot's wiring (plan/robot-wiring.md, Harel 2026-12-31): the robot in 3D with every cable, and beside it
// (on a phone: under it) everything in lists, the steps to wire it, and what it weighs. `robotId` null: a sandbox.
export function Wiring({
  robotId,
  robotName,
  page,
  source,
  robot,
  can,
  me,
}: {
  robotId: string | null;
  robotName: string;
  page: WiringPage;
  source: WiringSource;
  robot: { cadG: number | null; limitKg: number | null }; // from the newest Design check
  can: { tick: boolean; weigh: boolean; manage: boolean };
  me: string;
}) {
  const { data } = page;
  const { ticks, tick } = useTicks(robotId, page.ticks, me);
  const ticked = useMemo(() => new Set(Object.keys(ticks)), [ticks]);
  const [tab, setTab] = useState<Tab>("top");
  const [step, setStep] = useState(() => nextStep(data, new Set(Object.keys(page.ticks))) ?? 0);
  const [move, setMove] = useState(0); // moves the camera to the step or the top view
  const [picked, setPicked] = useState<Picked>(null);
  const [typed, setTyped] = useState(page.typed);
  const scene = useRef<WiringScene | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const weightRef = useRef<HTMLElement>(null);
  const weight = useMemo(() => weighWiring(data.weight, typed), [data, typed]);
  useWakeLock(tab === "build");

  const onScene = useCallback((s: WiringScene | null) => void (scene.current = s), []);
  const toTop = () => panel.current?.scrollTo({ top: 0 });
  const open = (t: Tab) => {
    setTab(t);
    setPicked(null);
    toTop();
    // Cables, Map and Parts leave the camera where it is.
    if (t === "top" || t === "build") setMove((n) => n + 1);
  };
  const toStep = useCallback((i: number) => {
    setStep(i);
    setTab("build");
    setPicked(null);
    setMove((n) => n + 1);
    panel.current?.scrollTo({ top: 0 });
  }, []);
  const pick = useCallback(
    (p: Picked) => {
      const same = !!p && !!picked && p.box === picked.box && p.cables.join() === picked.cables.join();
      const next = same ? null : p;
      setPicked(next);
      if (!next) return;
      const at = next.box ? data.boxes.find((b) => b.name === next.box)?.at : null;
      scene.current?.frame(next.cables, at);
      // Its row comes into sight when it was picked in the 3D.
      const row = next.box ? `box-${next.box}` : `cable-${next.cables[0]}`;
      requestAnimationFrame(() => document.getElementById(row)?.scrollIntoView({ block: "nearest" }));
    },
    [picked, data],
  );
  const wired = useMemo<Wired>(() => ({ data, ticks, ticked, tick: can.tick ? tick : null, picked, pick, toStep }), [data, ticks, ticked, can.tick, tick, picked, pick, toStep]);

  const weigh = async (name: string, grams: number | null) => {
    const was = typed;
    setTyped(Object.fromEntries([...Object.entries(was).filter(([n]) => n !== name), ...(grams === null ? [] : [[name, grams] as const])]));
    if (!robotId) return;
    const r = await safeAction(() => weighWiringPart(name, grams));
    if (!r.error) return;
    setTyped(was);
    toast(r.error, true);
  };

  return (
    <WiringContext.Provider value={wired}>
      <div className="relative -m-4 flex h-[calc(100dvh-var(--topbar-h,2.75rem))] flex-col md:-m-6 lg:flex-row">
        <div className="h-[42dvh] shrink-0 lg:h-auto lg:min-w-0 lg:flex-1">
          <Robot3D source={source} step={tab === "build" ? step : null} move={move} onScene={onScene} />
        </div>
        <div ref={side} className="relative flex min-h-0 flex-1 flex-col border-line bg-ink max-lg:border-t lg:w-[var(--wiring-w,29rem)] lg:max-w-[70%] lg:flex-none lg:border-l">
          <PanelEdge side={side} />
          <div className="space-y-2 border-b border-line bg-surface px-4 py-3">
            <div className="flex items-baseline gap-2 max-lg:hidden">
              <h1 className="display text-2xl text-accent">Wiring</h1>
              {robotId ? (
                <Link href={`/robots/${robotId}`} translate="no" className="min-w-0 truncate text-sm text-subtle hover:text-fg">
                  {robotName}
                </Link>
              ) : (
                <span className="text-sm text-subtle">{robotName}</span>
              )}
              <span className="flex-1" />
              {can.manage && <span className="text-xs text-subtle tabular-nums">W{page.version.seq}</span>}
            </div>
            {!page.version.shown && <Badge tone="warn">Only admins see this version</Badge>}
            <div className="[&_button]:px-1 [&_button]:whitespace-nowrap">
              <Segmented label="What to show" options={TABS} value={tab} onChange={open} />
            </div>
          </div>
          <div ref={panel} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
            {tab === "top" && (
              <TopView
                page={page}
                weight={weight}
                robot={robot}
                robotId={robotId}
                canManage={can.manage}
                onWeight={() => {
                  open("parts");
                  requestAnimationFrame(() => weightRef.current?.scrollIntoView({ block: "start" }));
                }}
              />
            )}
            {tab === "build" && <BuildTab step={step} />}
            {tab === "cables" && <CablesTab />}
            {tab === "map" && <MapTab />}
            {tab === "parts" && <PartsTab weight={weight} onWeigh={can.weigh ? weigh : null} weightRef={weightRef} />}
          </div>
        </div>
      </div>
    </WiringContext.Provider>
  );
}
