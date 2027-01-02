"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Context } from "@/lib/panel/bridge";
import type { Live } from "@/lib/panel/live";
import { newer, wantedOf, aroundNow, type Around } from "@/lib/panel/solid";
import { change, look, readContext, remove, start, usedBy, type Line, type Seen } from "@/lib/panel/solidRun";
import type { RobotSystem, WholeRobot } from "@/lib/panel/wholeRobot";
import { callOf } from "../../links/useLinks";
import type { Bridge } from "../useBridge";

// What's being done, outside the strip's own state: Onshape goes through another tab on the way, and the strip is drawn
// anew there and back.
type Run = { busy: string | null; error: string | null };
let run: Run = { busy: null, error: null };
const heard = new Set<() => void>();
const setRun = (r: Run) => {
  run = r;
  for (const f of heard) f();
};
const listen = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};
const IDLE: Run = { busy: null, error: null };

const LOOK_MS = 2500; // Onshape's own page: nothing is sent
const FRESH_MS = 10 * 60_000; // somebody may have updated a system's CAD since
const NOTHING: RobotSystem[] = [];

// Solid systems in the open Part Studio (lib/panel/solid.ts). `open`: the window is open, so the robot's systems are needed
// also when none are in yet.
export function useSolid(b: Bridge, live: Live | null, open: boolean, strength: number) {
  const { ask, place } = b;
  const robotId = live?.robot?.id ?? null;
  const here = b.bridge >= 4 && place?.kind === "partstudio" && place.wvm === "w" ? `${place.did}/${place.wvmid}/${place.eid}` : null;
  const can = !!here && !!robotId;
  const { busy, error } = useSyncExternalStore(listen, () => run, () => IDLE);
  const studio = useMemo(() => (here ? { did: here.split("/")[0], wid: here.split("/")[1], eid: here.split("/")[2] } : null), [here]);
  const line = useMemo<Line>(() => ({ call: callOf(ask), around: (a) => ask("around", a), parts: () => ask("parts") }), [ask]);

  // Whether they're here and shown: Onshape's own list may change it too (its Done button, another member).
  const [found, setFound] = useState<{ of: string; context: Context | null } | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!can || !here || busy) return;
    let on = true;
    const read = () =>
      readContext(line).then(
        (context) => on && setFound((f) => (f?.of === here && JSON.stringify(f.context) === JSON.stringify(context) ? f : { of: here, context })),
        () => {},
      );
    void read();
    const t = setInterval(() => document.visibilityState === "visible" && void read(), LOOK_MS);
    return () => {
      on = false;
      clearInterval(t);
    };
  }, [can, here, busy, line, turn]);
  const context = found && found.of === here ? found.context : null;
  const tab = context?.eid ?? null;

  // Which systems, and whether one has newer CAD.
  const [got, setGot] = useState<{ of: string; systems: RobotSystem[]; seen: Seen | null } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const need = can && !busy && (open || tab) ? `${here} ${robotId} ${tab ?? ""}` : null;
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && setTurn((n) => n + 1), FRESH_MS);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!need || !studio) return;
    let on = true;
    fetch(`/onshape/panel/robot/systems?robotId=${robotId}`)
      .then(async (r) => {
        if (!r.ok) throw new Error("The robot's systems couldn't be read.");
        const { systems } = (await r.json()) as WholeRobot;
        const seen = tab ? await look(line, studio, tab, systems) : null;
        if (!on) return;
        setGot({ of: need, systems, seen });
        setFailed(null);
      })
      .catch((e: Error) => on && setFailed(e.message));
    return () => {
      on = false;
    };
  }, [need, studio, robotId, tab, line, turn]);
  const now = got && got.of === need ? got : null;
  const systems = now?.systems ?? NOTHING;
  const rows = useMemo(() => now?.seen?.rows ?? systems.map((system) => ({ system, state: "out" as const, copies: [], at: null, inside: null })), [now, systems]);

  // As strong as the slider says; Onshape starts them nearly unseen.
  const shown = !!context?.on;
  useEffect(() => {
    if (shown) void ask("around", { do: "strength", value: strength }).catch(() => {});
  }, [shown, strength, ask, turn]);

  const doing = useCallback(async (first: string, what: (say: (text: string) => void) => Promise<string | void>) => {
    if (run.busy) return false;
    setRun({ busy: first, error: null });
    try {
      const wrong = await what((text) => setRun({ busy: text, error: null }));
      setRun({ busy: null, error: wrong || null });
      return !wrong;
    } catch (e) {
      setRun({ busy: null, error: e instanceof Error ? e.message : "Onshape didn't answer. Try again." });
      return false;
    } finally {
      setTurn((n) => n + 1);
    }
  }, []);

  return {
    can,
    busy,
    error: error ?? (open ? failed : null),
    context,
    shown,
    ready: !!now && (!tab || !!now.seen),
    systems,
    rows,
    newer: useMemo(() => newer(rows), [rows]),
    // `at`: where the robot stands in this tab.
    set: (ticked: ReadonlySet<string>, at: number[] | null) =>
      doing("Putting the systems together", async (say) => {
        const want: Around = wantedOf(rows, ticked);
        if (!context) return start(line, studio!, systems, want, at, say);
        const { missed } = await change(line, studio!, context, systems, want, at, say);
        if (!context.on) await ask("around", { do: "on", id: context.id });
        return missed.length ? `Onshape didn't change ${missed.join(", ")}. Try again.` : undefined;
      }),
    update: () =>
      doing("Updating the systems", async (say) => {
        const want = wantedOf(rows, new Set(Object.keys(aroundNow(rows))));
        const { missed } = await change(line, studio!, context!, systems, want, null, say);
        return missed.length ? `Onshape didn't update ${missed.join(", ")}. Try again.` : undefined;
      }),
    show: (on: boolean) => doing(on ? "Showing the systems" : "Hiding the systems", async () => void (await ask("around", on ? { do: "on", id: context!.id } : { do: "off" }))),
    usedBy: () => usedBy(line, studio!),
    remove: () => doing("Taking the systems out", () => remove(line, studio!, context!.eid)),
    clear: () => setRun({ busy: run.busy, error: null }),
  };
}
