"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";

// The window loads with the tutorials' text only when "?" is first pressed.
const HelpWindow = dynamic(() => import("./HelpWindow"), { ssr: false });

// The top bar's "?": the tutorial for what's on screen (the open window's, else the page's), as a
// window over the page. "?" on the keyboard opens it too, when not typing (Harel, 2026-12-01).
export function HelpButton({ className }: { className: string }) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // A new page closes it (its own links, or the page moving on underneath).
  const pathname = usePathname();
  const [shownOn, setShownOn] = useState(pathname);
  if (shownOn !== pathname) {
    setShownOn(pathname);
    if (open) setOpen(false);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      e.preventDefault();
      setLoaded(true);
      setOpen((o) => !o);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setLoaded(true);
          setOpen(true);
        }}
        // Loading starts on hover, so the window is ready by the click.
        onPointerEnter={() => setLoaded(true)}
        className={className}
        aria-label="Help for this page"
        title="Help for this page (?)"
      >
        <Icon name="help" className="h-5 w-5" />
      </button>
      {loaded && <HelpWindow open={open} onClose={() => setOpen(false)} />}
    </>
  );
}
