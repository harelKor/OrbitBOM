"use client";

import { createContext, useContext, useState } from "react";
import { initials } from "@/components/ui/Avatar";

const Me = createContext<string | null>(null);
export const PanelMe = ({ name, children }: { name: string | null; children: React.ReactNode }) => <Me.Provider value={name}>{children}</Me.Provider>;

// Who the panel is signed in as, in every page's head (SEC-2): on a shared CAD-room PC it says whose name its commits,
// comments and inserts go under. Pressed, it has Sign out.
export function PanelAccount() {
  const name = useContext(Me);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!name) return null;
  async function signOut() {
    setBusy(true);
    await fetch("/api/panel/logout", { method: "POST" }).catch(() => null);
    window.location.reload();
  }
  return (
    <span className="relative shrink-0">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} title={`Signed in as ${name}`} translate="no" className="press flex size-7 items-center justify-center rounded-full bg-raised text-[0.6875rem] font-semibold text-fg-2 ring-1 ring-line hover:ring-accent/60">
        {initials(name)}
      </button>
      {open && (
        <span className="absolute end-0 top-9 z-30 flex w-max max-w-64 flex-col gap-2 rounded-lg border border-line bg-surface p-3 text-xs shadow-lg">
          <span className="text-muted">
            Signed in as <b translate="no" className="text-fg">{name}</b>
          </span>
          <button type="button" className="btn h-8 justify-center text-xs" onClick={signOut} disabled={busy}>
            {busy ? "Signing out…" : "Sign out"}
          </button>
        </span>
      )}
    </span>
  );
}
