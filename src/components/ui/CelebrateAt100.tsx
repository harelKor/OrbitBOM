"use client";

import { useEffect } from "react";
import { celebrate } from "./celebrate";

// Celebrates once when a percentage this device saw below 100 reaches 100 (a save made here, or
// one that came in with a refresh). What the device saw last is kept for the tab's life only, so
// opening a page that is already done never fires it.
export function CelebrateAt100({ id, percent }: { id: string; percent: number }) {
  useEffect(() => {
    const key = `seen%:${id}`;
    const before = Number(sessionStorage.getItem(key) ?? NaN);
    sessionStorage.setItem(key, String(percent));
    if (percent >= 100 && before < 100) celebrate();
  }, [id, percent]);
  return null;
}
