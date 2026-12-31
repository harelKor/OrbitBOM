"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { topPartWindow } from "@/components/bom/PartDetailsHost";
import { captureView, encodeView } from "@/components/viewer/viewState";
import { BEAT_MS, FOLLOWED_BEAT_MS } from "@/lib/presence/beats";
import { currentScene } from "./followBus";

// Says where this tab is, every 15 s while it's on screen and at once on another page (Harel,
// 2026-12-31: the owner's "who is in the app right now"). While the owner follows the tab the answer
// says so, and it beats every 1.5 s with the part window and the 3D view. Nothing shows on screen.
const tabId = () => {
  try {
    let id = sessionStorage.getItem("orbit:tab");
    if (!id) sessionStorage.setItem("orbit:tab", (id = crypto.randomUUID().replace(/-/g, "")));
    return id;
  } catch {
    return null;
  }
};

let followed = false;

function send(extra: { hidden?: boolean; gone?: boolean } = {}) {
  const tab = tabId();
  if (!tab) return;
  const scene = followed ? currentScene() : null;
  let view: string | null = null;
  try {
    view = scene ? encodeView(captureView(scene)) : null;
  } catch {}
  const body = JSON.stringify({ tab, path: location.pathname + location.search, part: topPartWindow(), view, ...extra });
  if (extra.gone || extra.hidden) {
    navigator.sendBeacon?.("/api/presence", new Blob([body], { type: "application/json" }));
    return;
  }
  return fetch("/api/presence", { method: "POST", headers: { "Content-Type": "application/json" }, body, cache: "no-store", keepalive: true })
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { followed?: boolean } | null) => {
      followed = !!d?.followed;
    })
    .catch(() => {});
}

export function AppPresence() {
  const pathname = usePathname();
  useEffect(() => {
    if (document.visibilityState === "visible") void send();
  }, [pathname]);
  useEffect(() => {
    let timer = 0;
    const loop = async () => {
      if (document.visibilityState === "visible") await send();
      timer = window.setTimeout(loop, followed ? FOLLOWED_BEAT_MS : BEAT_MS);
    };
    timer = window.setTimeout(loop, BEAT_MS);
    const onVisible = () => (document.visibilityState === "visible" ? void send() : void send({ hidden: true }));
    const onHide = () => void send({ gone: true });
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pagehide", onHide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", onHide);
    };
  }, []);
  return null;
}
