"use client";

import { useState } from "react";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { Dialog } from "@/components/Dialog";
import { useStoredChoice } from "@/components/ui/useStoredChoice";
import { screwSize } from "@/lib/assembly/fastenerSize";

// Screws drawn at their real size (Harel, 2026-12-25): a screen doesn't say how big it is, so each
// phone is measured once by holding a card against it. A bank or student card is 54 mm across.
const CARD_MM = 54;
const ANY = { includes: (v: string) => /^\d+(\.\d+)?$/.test(v) } as unknown as readonly string[];
function useScreenSize(): [number | null, (pxPerMm: number) => void] {
  const [v, set] = useStoredChoice<string>("orbitparts.px-per-mm", ANY, "");
  return [v ? Number(v) : null, (n) => set(n.toFixed(3))];
}

function RealScrew({ name, pxPerMm }: { name: string; pxPerMm: number | null }) { // null: not known yet, drawn to fit
  const s = screwSize(name);
  if (!s) return null;
  const { d, length, head } = s;
  const wide = head === "set" ? d : d * (head === "button" || head === "flat" ? 1.9 : 1.6);
  const tall = head === "set" ? 0 : head === "button" || head === "low" ? d * 0.55 : head === "flat" ? 0 : d;
  // A flat head's length is measured with its head, the others' without.
  const w = length + tall + 1;
  const h = wide + 1;
  const mid = h / 2;
  const x0 = 0.5 + tall;
  // Never cut off (Harel, 2026-12-26): the window grows to it, and one wider than the screen stands upright.
  const up = !!pxPerMm && w * pxPerMm > window.innerWidth - 100;
  const [across, down] = up ? [h, w] : [w, h];
  return (
    <svg {...(pxPerMm ? { width: across * pxPerMm, height: down * pxPerMm, className: "mx-auto block max-w-none" } : { className: "mx-auto block max-h-24 w-full" })} viewBox={`0 0 ${across} ${down}`} role="img" aria-label={pxPerMm ? "At its real size" : undefined}>
      <g transform={up ? "matrix(0 1 1 0 0 0)" : undefined}>
      <rect x={x0} y={mid - d / 2} width={length} height={d} fill="#9aa1ad" />
      {Array.from({ length: Math.floor(length / 0.8) }, (_, i) => (
        <path key={i} d={`M${x0 + i * 0.8} ${mid - d / 2}l.4 ${d}`} stroke="#6b7280" strokeWidth=".22" />
      ))}
      {head === "flat" ? (
        <path d={`M${x0} ${mid - wide / 2}L${x0 + d * 0.5} ${mid - d / 2}V${mid + d / 2}L${x0} ${mid + wide / 2}Z`} fill="#6b7280" />
      ) : head === "button" || head === "low" ? (
        <path d={`M${x0} ${mid - wide / 2}Q0.5 ${mid - wide / 2.6} 0.5 ${mid}T${x0} ${mid + wide / 2}Z`} fill="#6b7280" />
      ) : tall ? (
        <rect x="0.5" y={mid - wide / 2} width={tall} height={wide} rx="0.5" fill="#6b7280" />
      ) : null}
      </g>
    </svg>
  );
}

// A screw's picture, opened from the step's list (Harel, 2026-12-26).
export function ScrewWindow({ part, onClose }: { part: { id: string; name: string; qty: number; thumbUrl: string | null }; onClose: () => void }) {
  const [pxPerMm, setPxPerMm] = useScreenSize();
  const [sizing, setSizing] = useState(false);
  const drawn = !!screwSize(part.name);
  return (
    <>
      <Dialog open onClose={onClose} width="w-min min-w-[min(22rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)]" title={<><span translate="no">{part.name}</span> <span className="font-bold tabular-nums">×{part.qty}</span></>}>
        {part.thumbUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={part.thumbUrl} alt="" className="mb-3 h-44 w-full rounded-lg bg-white object-contain p-2" />
        )}
        {drawn && (
          <div className="rounded-lg bg-white p-3">
            <RealScrew name={part.name} pxPerMm={pxPerMm} />
          </div>
        )}
        {drawn && pxPerMm && <p className="mt-1 text-center text-xs text-muted">At its real size</p>}
        {!part.thumbUrl && !drawn && <p className="rounded-lg bg-raised p-6 text-center text-sm text-muted">No picture</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {drawn && (
            <button type="button" className="btn min-h-10" onClick={() => setSizing(true)}>
              {pxPerMm ? "Set real size" : "Show at real size"}
            </button>
          )}
          <button
            type="button"
            className="btn min-h-10"
            onClick={() => {
              onClose();
              void openPartWindow(part.id);
            }}
          >
            Open part
          </button>
        </div>
      </Dialog>
      {sizing && <ScreenSizeWindow value={pxPerMm} onSave={setPxPerMm} onClose={() => setSizing(false)} />}
    </>
  );
}

function ScreenSizeWindow({ value, onSave, onClose }: { value: number | null; onSave: (pxPerMm: number) => void; onClose: () => void }) {
  const [px, setPx] = useState(value ?? 96 / 25.4);
  return (
    <Dialog open onClose={onClose} title="Set real size">
      <p>Hold a bank card or student card against the screen, short side across. Drag until the blue box is as wide as the card.</p>
      <div className="-mx-4 my-4 overflow-hidden">
        <div className="mx-auto flex h-28 items-center justify-center rounded-lg bg-accent font-semibold text-white tabular-nums" style={{ width: CARD_MM * px }}>
          54 mm
        </div>
      </div>
      <input type="range" min={2.4} max={9} step={0.02} value={px} onChange={(e) => setPx(Number(e.target.value))} className="h-9 w-full accent-accent" aria-label="Width of the box" />
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className="btn min-h-10" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn-primary min-h-10"
          onClick={() => {
            onSave(px);
            onClose();
          }}
        >
          It matches
        </button>
      </div>
    </Dialog>
  );
}
