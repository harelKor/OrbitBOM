"use client";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { useContext, useEffect, useMemo, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { CollisionHost } from "@/components/bom/Collision";
import { openPartWindow, PartDetailsProvider, useTopPartWindow } from "@/components/bom/PartDetailsHost";
import { InventoryPopupProvider } from "@/components/inventory/InventoryPopup";
import { RenameWindowHost } from "@/components/naming/RenameWindow";
import { MaterialColorsProvider } from "@/components/shell/MaterialColors";
import { ModeProvider } from "@/components/shell/ModeContext";
import type { Mode } from "@/components/shell/mode";
import { StickerHost } from "@/components/stickers/StickerHost";
import { Toaster } from "@/components/ui/Toaster";
import { ConfirmHost } from "@/components/ui/useConfirm";
import { viaPanel } from "@/lib/panelScope";
import { useOver } from "../live/useOver";
import { PART_CLOSED } from "./closed";

// Says to the strip around it that the window was closed.
const close = () => window.parent.postMessage({ orbitparts: PART_CLOSED }, location.origin);
const inPanel = (path: string) => path.startsWith("/onshape/panel");
// Another page of the app opens in a tab of its own: this frame has only the panel's sign-in, and no room for it.
const leave = (href: string) => window.open(href, "_blank", "noopener");

export function PartOverOnshape({ id, signedIn, isAdmin, mode, colors, dark }: { id: string | null; signedIn: boolean; isAdmin: boolean; mode: Mode | null; colors: Record<string, string>; dark: boolean }) {
  useOver(true);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);
  const router = useContext(AppRouterContext);
  const outside = useMemo(() => router && { ...router, prefetch: () => {}, push: (href: string) => void leave(href), replace: (href: string) => void leave(href) }, [router]);
  useEffect(() => {
    const click = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || e.defaultPrevented) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || inPanel(url.pathname) || a.download) return;
      if (url.pathname.startsWith("/api/")) {
        // A file: under the panel's own sign-in. One fetched by its button goes there by itself.
        a.href = viaPanel(url.pathname + url.search);
        return;
      }
      e.preventDefault();
      leave(a.href);
    };
    document.addEventListener("click", click, true);
    return () => document.removeEventListener("click", click, true);
  }, []);
  if (!id || !mode)
    return (
      <Dialog open onClose={close} title="Part">
        <p className="text-sm text-muted">{signedIn ? "That part is gone." : "Sign in first: press OrbitParts in the corner."}</p>
      </Dialog>
    );
  return (
    <AppRouterContext.Provider value={outside}>
      <ModeProvider initial={mode} isAdmin={isAdmin}>
        <MaterialColorsProvider initial={colors} stamp={1}>
          <InventoryPopupProvider>
            <PartDetailsProvider>
              <CollisionHost />
            </PartDetailsProvider>
            {/* After the provider, which has to be listening when this asks for the part. */}
            <Opened id={id} />
            <Toaster />
            <ConfirmHost />
            <RenameWindowHost />
            <StickerHost />
          </InventoryPopupProvider>
        </MaterialColorsProvider>
      </ModeProvider>
    </AppRouterContext.Provider>
  );
}

function Opened({ id }: { id: string }) {
  const [found, setFound] = useState<boolean | null>(null);
  const top = useTopPartWindow();
  useEffect(() => {
    let on = true;
    void openPartWindow(id).then((ok) => on && setFound(ok));
    return () => {
      on = false;
    };
  }, [id]);
  // Its last window closed.
  const [was, setWas] = useState(false);
  if (top && !was) setWas(true);
  useEffect(() => {
    if (was && !top) close();
  }, [was, top]);
  if (top || was) return null;
  return (
    <Dialog open onClose={close} title="Part" compact width="w-[min(74rem,calc(100vw-2rem))]">
      <p className="py-8 text-center text-sm text-muted">{found === false ? "Couldn't open this part. Close this and try again." : "Loading…"}</p>
    </Dialog>
  );
}
