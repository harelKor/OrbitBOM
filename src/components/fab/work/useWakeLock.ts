"use client";

import { useEffect } from "react";

// Keeps the phone's screen on while a job is open: it lies beside the machine with a drawing on it,
// and gloves can't unlock it. The browser lets go when the page is hidden, so it's asked for again
// when the page comes back. Browsers without it (or on low battery) just sleep as usual.
export function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let live = true;
    const ask = async () => {
      if (document.visibilityState !== "visible" || !("wakeLock" in navigator)) return;
      try {
        const got = await navigator.wakeLock.request("screen");
        if (live) lock = got;
        else void got.release();
      } catch {}
    };
    void ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release().catch(() => {});
    };
  }, []);
}
