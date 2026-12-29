"use client";

import { useEffect } from "react";

// The browser's own full screen and a screen that stays awake, for Present. Both are extras: a browser
// that refuses either (an iPhone, a tab without permission) still presents.
type KeyboardLock = { lock?: (keys: string[]) => Promise<void>; unlock?: () => void };
const keyboard = () => (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;

// Full screen because of Present, so only then is it left with it (the installed app is full screen anyway).
let ours = false;

// From the press itself: browsers allow it only then.
export function enterFullScreen() {
  if (document.fullscreenElement || !document.documentElement.requestFullscreen) return;
  document.documentElement
    .requestFullscreen({ navigationUI: "hide" })
    .then(() => {
      ours = true;
      // Esc comes to the page, as in the installed app (AppFullscreen): one press leaves both.
      keyboard()?.lock?.(["Escape"]).catch(() => {});
    })
    .catch(() => {});
}

export function leaveFullScreen() {
  if (!ours) return;
  ours = false;
  keyboard()?.unlock?.();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

// `onExit`: the browser left full screen by itself (Esc, a phone's Back).
export function useBigScreen(on: boolean, onExit: () => void) {
  useEffect(() => {
    if (!on) return;
    const changed = () => {
      if (!ours || document.fullscreenElement) return;
      ours = false;
      onExit();
    };
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, [on, onExit]);
  useEffect(() => {
    if (!on || !navigator.wakeLock) return;
    let held: WakeLockSentinel | null = null;
    let gone = false;
    // The browser lets go of it whenever the page is hidden.
    const hold = () => {
      if (document.visibilityState !== "visible" || (held && !held.released)) return;
      navigator.wakeLock.request("screen").then(
        (lock) => {
          if (gone) void lock.release();
          else held = lock;
        },
        () => {},
      );
    };
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", hold);
      void held?.release();
    };
  }, [on]);
}
