"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { NAMING_DOCK_EVENT, namingDock } from "@/components/dashboard/modelEvents";
import { OPEN_3D_EVENT, OPEN_3D_HASH, type Open3dDetail } from "@/components/dashboard/open3d";
import { Icon } from "@/components/ui/Icon";
import { useStoredChoice } from "@/components/ui/useStoredChoice";

const KEY = "orbit-system-3d"; // "open": this device shows the system's 3D on a phone too
const WIDE = "(min-width: 40rem)"; // Tailwind's sm
const subscribeWide = (on: () => void) => {
  const mq = matchMedia(WIDE);
  mq.addEventListener("change", on);
  return () => mq.removeEventListener("change", on);
};
const subscribeDock = (on: () => void) => {
  window.addEventListener(NAMING_DOCK_EVENT, on);
  return () => window.removeEventListener(NAMING_DOCK_EVENT, on);
};

// A system page's 3D view (Harel, 2026-12-30): from sm up as before; on a phone a slim "Show 3D"
// strip, so the page starts with the parts, and the view (three.js, the model's files) isn't loaded
// until it's pressed. The device remembers the choice. The Naming window's 3D pane, "Open system
// 3D" and a #3d link mount it by themselves. Nothing is drawn inside until the browser says how
// wide it is (null on the server), so a phone never starts the view.
export function PhoneModelFold({ children }: { children: React.ReactNode }) {
  const wide = useSyncExternalStore(subscribeWide, () => matchMedia(WIDE).matches, () => null);
  const [choice, setChoice] = useStoredChoice(KEY, ["open", "closed"] as const, "closed");
  const docked = useSyncExternalStore(subscribeDock, () => !!namingDock(), () => false);
  const [asked, setAsked] = useState(false); // Open system 3D, or a #3d link
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is only known in the browser, once
    if (window.location.hash === OPEN_3D_HASH) setAsked(true);
  }, []);
  const open = choice === "open" || docked || asked;
  const shown = wide === true || open;
  // The BOM menu's Open system 3D while folded: the view mounts and opens large (it reads #3d).
  useEffect(() => {
    if (shown) return;
    const onAsk = (e: Event) => {
      if ((e as CustomEvent<Open3dDetail>).detail.scope !== "system") return;
      e.preventDefault();
      history.replaceState(history.state, "", window.location.pathname + window.location.search + OPEN_3D_HASH);
      setAsked(true);
    };
    window.addEventListener(OPEN_3D_EVENT, onAsk);
    return () => window.removeEventListener(OPEN_3D_EVENT, onAsk);
  }, [shown]);
  const choose = (next: boolean) => {
    setChoice(next ? "open" : "closed");
    if (!next) setAsked(false);
  };

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => choose(true)}
          className="card-interactive flex h-14 w-full items-center gap-3 px-4 text-left active:scale-[0.98] sm:hidden"
        >
          <Icon name="cube" className="h-5 w-5 shrink-0 text-accent" />
          <span className="flex-1 font-medium text-fg-2">Show 3D</span>
          <Icon name="chevron" className="h-5 w-5 shrink-0 text-subtle" />
        </button>
      )}
      <div className={`h-[26rem] min-w-0 flex-col ${open ? "flex" : "hidden sm:flex"}`}>
        {open && (
          <button type="button" onClick={() => choose(false)} className="press mb-1 self-end rounded-full px-3 py-1 text-sm font-medium text-muted hover:text-fg active:scale-[0.98] pointer-coarse:min-h-9 sm:hidden">
            Hide 3D
          </button>
        )}
        {shown && children}
      </div>
    </>
  );
}
