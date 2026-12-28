"use client";

// Scan beside the search, on every page with the top bar (Harel, 2026-12-28). The camera and what it needs are
// fetched when it's pressed, or a moment before.
import { lazy, Suspense, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/ui/Icon";

const load = () => import("./ScanAnywhere");
const ScanAnywhere = lazy(() => load().then((m) => ({ default: m.ScanAnywhere })));

export function ScanAnywhereButton({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const warm = () => void load().catch(() => {});
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} onPointerEnter={warm} onFocus={warm} className={className} aria-label="Scan a part" title="Scan a part">
        <Icon name="scan" className="h-5 w-5" />
      </button>
      {/* On the page itself: inside the bar it would lie under the page's own windows. */}
      {open &&
        createPortal(
          <Suspense fallback={null}>
            <ScanAnywhere onClose={() => setOpen(false)} />
          </Suspense>,
          document.body,
        )}
    </>
  );
}
