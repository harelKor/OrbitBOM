"use client";

import { viaPanel } from "@/lib/panelScope";

// The panel's cookie is sent only to /onshape/panel and /api/panel (plan/panel-signin.md), but the
// shared components it shows (Commit window, 3D views, snips…) fetch /api/<route>. On panel pages,
// those go through /api/panel/x/<route> instead, which the proxy hands to the same route. Patched
// when this module loads, before any component on the page has run an effect.
type Patched = typeof fetch & { orbitPanel?: true };

function rewrite(input: RequestInfo | URL): RequestInfo | URL {
  if (!location.pathname.startsWith("/onshape/panel")) return input;
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
  if (url.origin !== location.origin) return input;
  const via = viaPanel(url.pathname + url.search);
  if (via === url.pathname + url.search) return input;
  const next = new URL(via + url.hash, location.origin);
  return input instanceof Request ? new Request(next, input) : typeof input === "string" ? next.pathname + next.search + next.hash : next;
}

if (typeof window !== "undefined" && !(window.fetch as Patched).orbitPanel) {
  const original = window.fetch.bind(window);
  const patched: Patched = (input, init) => original(rewrite(input), init);
  patched.orbitPanel = true;
  window.fetch = patched;
  // A picture asks by its address, not through fetch: one that was refused is asked for again the panel's way.
  addEventListener(
    "error",
    (e) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement)) return;
      const via = rewrite(img.src);
      if (typeof via === "string" && via !== img.src) img.src = via;
    },
    true,
  );
}

export function PanelFetch() {
  return null;
}
