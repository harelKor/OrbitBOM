"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { useRobotParts } from "@/components/scan/useRobotParts";
import { useCan } from "@/components/shell/ModeContext";
import { stickerPath } from "@/lib/stickers/code";
import type { Draft } from "./ItemForm";
import type { ScanPick } from "./scan/ScanFound";
import { Scanner } from "./scan/Scanner";
import type { InvCategory, Item, Location } from "./types";
import { UnpackWindow } from "./UnpackWindow";

// Inventory's Scan, and lending's: the camera (scan/Scanner.tsx) in a window. Inventory's knows the robots' parts too
// (Harel, 2026-12-28), as the Scan beside the search does; what's lent is picked from the shelf only.
const WithParts = (p: Omit<React.ComponentProps<typeof Scanner>, "bom">) => <Scanner {...p} bom={useRobotParts(null, p.items)} />;
export function ScanButton({
  onCode,
  onNew,
  items,
  categories,
  locations,
  pick,
}: {
  onCode: (code: string) => void;
  onNew?: (over: Partial<Draft>) => void;
  items: Item[];
  categories: InvCategory[];
  locations: Location[];
  pick?: ScanPick; // lending: a found item's button adds it to the picks
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [unpacking, setUnpacking] = useState(false);
  const canWork = useCan("work");
  const canAdd = canWork && !!onNew;
  const Camera = pick ? Scanner : WithParts;
  return (
    <>
      <button
        type="button"
        // mousedown keeps the add box focused, so the button doesn't hide under the tap
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen(true)}
        className="btn min-h-12 shrink-0 self-start active:scale-[0.98]"
        title="Scan a part, a barcode or a SKU with the camera"
      >
        <span aria-hidden>▥</span> Scan
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Scan">
        {/* Unpack a delivery (Harel, 2026-12-31): Inventory's Scan only, not lending's picking. */}
        {open && canWork && !pick && (
          <button
            type="button"
            className="btn mb-3 min-h-11 w-full justify-center gap-2 active:scale-[0.98]"
            onClick={() => {
              setOpen(false);
              setUnpacking(true);
            }}
            title="Scan what came, one item after another: each goes from In Route onto the shelf"
          >
            <span aria-hidden>📦</span> Unpack a delivery
          </button>
        )}
        {open && (
          <Camera
            canAdd={canAdd}
            items={items}
            categories={categories}
            locations={locations}
            pick={pick}
            onCode={(code) => {
              setOpen(false);
              onCode(code);
            }}
            // A made part's sticker: its own page says whether it's the right version.
            onPart={(code) => {
              setOpen(false);
              router.push(stickerPath(code));
            }}
            onNew={(over) => {
              setOpen(false);
              onNew?.(over);
            }}
            onClose={() => setOpen(false)}
          />
        )}
      </Dialog>
      {unpacking && <UnpackWindow items={items} categories={categories} locations={locations} onClose={() => setUnpacking(false)} />}
    </>
  );
}
