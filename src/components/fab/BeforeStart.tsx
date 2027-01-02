"use client";

import { useEffect } from "react";
import { Dialog } from "@/components/Dialog";
import { startLines } from "@/lib/drawing/jobs";
import { useJobs } from "./useJobs";

// Before you press Start, on the CNC (Harel, 2027-01-01): what these parts need beyond the usual, from the
// team's own faults. `auto`: after "I'm on it", when it opens only if something about them is special, so it
// isn't the same every time and nobody reads it.
export function BeforeStart({ partIds, auto, onClose }: { partIds: string[]; auto: boolean; onClose: () => void }) {
  const jobs = useJobs(partIds);
  const lines = jobs && startLines(Object.values(jobs));
  const nothing = auto && !!lines && !lines.length;
  useEffect(() => {
    if (nothing) onClose();
  }, [nothing, onClose]);
  if (!lines || nothing) return null;
  return (
    <Dialog open onClose={onClose} title="Before you press Start" sheet>
      <ul className="space-y-2.5">
        {lines.map((l) => (
          <li key={l.key} className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-base leading-snug font-semibold text-fg">
            {l.key === "faces" ? (
              "Cut from both faces: the harder face goes up first."
            ) : l.key === "sinks" ? (
              "Countersinks: no hold-down screws near them until they're cut."
            ) : (
              <>
                <span className="block">Fits: cut at 0 and measure. Then step down to:</span>
                <span className="mt-1.5 grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5">
                  {l.fits!.map((f) => (
                    <span key={f.name} className="contents">
                      <span>{f.name}</span>
                      <span dir="ltr" className="font-mono font-bold tabular-nums">{f.leave}</span>
                    </span>
                  ))}
                </span>
              </>
            )}
          </li>
        ))}
        <li className="px-3 text-sm text-fg-2">Tools zeroed. RPM read aloud.</li>
        <li className="px-3 text-sm text-fg-2">Bed clear of old screws. Clamps outside the path.</li>
      </ul>
      <button type="button" autoFocus onClick={onClose} className="btn-primary mt-4 min-h-12 w-full justify-center text-base font-bold active:scale-[0.98]">
        Checked
      </button>
    </Dialog>
  );
}
