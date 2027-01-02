"use client";

import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { Icon } from "@/components/ui/Icon";
import { ownerPartId, type CardPart } from "./types";

// The photo sent with why a part went to Reproduction or Secondary Production (Harel, 2027-01-02). The
// link is signed when it's asked for; the key's end makes a newer photo another address.
export const notePhotoUrl = (part: CardPart) => (part.notePhoto ? `/api/parts/${ownerPartId(part)}/note-photo?k=${part.notePhoto.slice(-12, -4)}` : null);

// A small picture button in a part's cloud: a press opens the photo over the page.
export function PhotoButton({ url, className = "" }: { url: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    // The card under it, and the cloud itself, open on a tap.
    <span className="contents" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open the photo"
        title="Open the photo"
        className={`press relative flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#111318] text-white after:absolute after:-inset-2 active:scale-[0.98] ${className}`}
      >
        <Icon name="image" className="h-4 w-4" />
      </button>
      {open && (
        <Dialog open onClose={() => setOpen(false)} title="Photo">
          {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived R2 link */}
          <img src={url} alt="" className="mx-auto max-h-[75dvh] max-w-full rounded-lg object-contain" />
        </Dialog>
      )}
    </span>
  );
}
