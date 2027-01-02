"use client";

import { useLayoutEffect } from "react";

// While `on`, this page lies over Onshape: see-through but for its windows (globals.css, data-over).
export function useOver(on: boolean) {
  useLayoutEffect(() => {
    if (!on) return;
    document.documentElement.dataset.over = "";
    return () => void delete document.documentElement.dataset.over;
  }, [on]);
}
