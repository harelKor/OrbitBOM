"use client";

import { useEffect, useRef } from "react";
import { makeBackStack } from "./backStack";
import { topModal } from "./TopLayer";

let stack: ReturnType<typeof makeBackStack> | null = null;
function backStack() {
  if (stack) return stack;
  const s = (stack = makeBackStack({
    history: window.history,
    href: () => window.location.href,
    topModal,
    askToClose: (el) => {
      const dialog = el as HTMLDialogElement;
      if (typeof dialog.requestClose === "function") return dialog.requestClose();
      // Older browsers: the same two steps by hand, so a window that asks first still can.
      if (dialog.dispatchEvent(new Event("cancel", { cancelable: true }))) dialog.close();
    },
  }));
  window.addEventListener("popstate", (e) => s.popped(e.state));
  return s;
}

// While `open`, the browser's Back (a phone's swipe, a mouse's side button) calls `close` instead of
// leaving the page. `own`: this window's own <dialog>, to tell a window opened above it apart.
export function useBackCloses(open: boolean, close: () => void, own?: () => Element | null) {
  const latest = useRef({ close, own });
  useEffect(() => {
    latest.current = { close, own };
  });
  useEffect(() => {
    // Inside Onshape, Back is Onshape's own: a step back taken here could change its tab.
    if (!open || window.location.pathname.startsWith("/onshape/panel")) return;
    const id = backStack().opened({ close: () => latest.current.close(), own: () => latest.current.own?.() ?? null });
    return () => backStack().closed(id);
  }, [open]);
}

// Once per app: tells the stack when the page itself changed.
export function useBackPages(pathname: string) {
  useEffect(() => backStack().moved(), [pathname]);
}
