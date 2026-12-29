"use client";

import { useEffect } from "react";

const IDLE_MS = 10 * 60_000; // a phone left on the bench goes dark again

// While a step is open on a phone or tablet its screen stays on (Harel, 2026-12-29: gloves on, both hands
// busy). Let go after ten minutes with no touch, and asked for again at the next one or when the page comes
// back on screen (hiding the page drops it by itself). Nothing where the browser can't.
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !("wakeLock" in navigator) || !matchMedia("(pointer: coarse)").matches) return;
    let lock: WakeLockSentinel | null = null;
    let asking = false;
    let gone = false;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const drop = () => {
      void lock?.release().catch(() => {});
      lock = null;
    };
    const keep = async () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(idle);
      idle = setTimeout(drop, IDLE_MS);
      if (asking || (lock && !lock.released)) return;
      asking = true;
      const got = await navigator.wakeLock.request("screen").catch(() => null); // refused: low battery, say
      asking = false;
      if (gone) void got?.release().catch(() => {});
      else lock = got;
    };
    void keep();
    const events = ["pointerdown", "scroll", "keydown"] as const;
    for (const e of events) window.addEventListener(e, keep, { passive: true });
    document.addEventListener("visibilitychange", keep);
    return () => {
      gone = true;
      clearTimeout(idle);
      drop();
      for (const e of events) window.removeEventListener(e, keep);
      document.removeEventListener("visibilitychange", keep);
    };
  }, [on]);
}
