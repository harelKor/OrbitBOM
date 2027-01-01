"use client";

import { useEffect } from "react";

// Alt+O opens and closes the extension's window (plan/onshape-extension.md). Pressed while writing in one of our
// pages, only that page hears it, so it's passed on to the page around it. In Onshape's own panel nobody listens.
export function PanelKey() {
  useEffect(() => {
    if (window.parent === window) return;
    const key = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.code !== "KeyO") return;
      e.preventDefault();
      window.parent.postMessage({ orbitparts: "toggle" }, "*");
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return null;
}
