"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";

// "Signed in as <name> · Sign out" on every panel page (SEC-2): on a shared CAD-room PC the panel
// says whose name its commits, comments and inserts go under.
export function PanelAccount({ name }: { name: string }) {
  const [busy, setBusy] = useState(false);
  const path = usePathname();
  const strip = path.startsWith("/onshape/panel/live") || path.startsWith("/onshape/panel/part") || path.startsWith("/onshape/panel/changes");
  async function signOut() {
    setBusy(true);
    await fetch("/api/panel/logout", { method: "POST" }).catch(() => null);
    window.location.reload();
  }
  // The extension's strip is a line or two high and has its own; a part's window lies over Onshape, and
  // an update says the name beside its Commit button.
  if (strip) return null;
  return (
    <div className="flex items-center justify-end gap-1 px-4 pt-2 text-xs text-muted">
      <span className="min-w-0 truncate">
        Signed in as <b translate="no" className="font-medium text-fg-2">{name}</b>
      </span>
      <span aria-hidden>·</span>
      <button className="shrink-0 rounded px-1 text-accent hover:underline disabled:opacity-60 pointer-coarse:min-h-9" onClick={signOut} disabled={busy}>
        {busy ? "Signing out…" : "Sign out"}
      </button>
    </div>
  );
}
