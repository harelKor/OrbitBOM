"use client";

// Scan from the bar at the top of every page (Harel, 2026-12-28: "a button near the global search bar"): the
// camera of Inventory's Scan. One window shows what it found: a made part with its system, status and place, an item
// of the inventory with Take. On a robot's page its own parts are looked through first.
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { handOver } from "@/components/inventory/scan/handOver";
import { Scanner } from "@/components/inventory/scan/Scanner";
import type { InvCategory, Item, Location } from "@/components/inventory/types";
import { useFilters } from "@/components/shell/FilterContext";
import { useCan } from "@/components/shell/ModeContext";
import { stickerPath } from "@/lib/stickers/code";
import { isUuid } from "@/lib/uuid";
import { useRobotParts } from "./useRobotParts";

type ShelfData = { items: Item[]; categories: InvCategory[]; locations: Location[] };
// The shelf as it was at the last scan of this visit: the next one starts with it, and it's read again meanwhile.
let kept: ShelfData | null = null;
const NONE: ShelfData = { items: [], categories: [], locations: [] };

export function ScanAnywhere({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const canAdd = useCan("work");
  const { setFilters } = useFilters();
  const robot = robotIn(usePathname());
  const [shelf, setShelf] = useState(kept);
  const [failed, setFailed] = useState(false);
  const bom = useRobotParts(robot, shelf?.items);

  const [taken, setTaken] = useState(0); // the shelf is read again after each Take
  useEffect(() => {
    let gone = false;
    fetch("/api/inventory/shelf")
      .then((r) => (r.ok ? (r.json() as Promise<ShelfData>) : null))
      .catch(() => null)
      .then((s) => {
        if (gone) return;
        if (s) setShelf((kept = s));
        else setFailed(true);
      });
    return () => {
      gone = true;
    };
  }, [taken]);

  return (
    <Dialog open onClose={onClose} title="Scan">
      {shelf || !failed ? (
        <Scanner
          canAdd={canAdd}
          {...(shelf ?? NONE)}
          waiting={!shelf}
          bom={bom}
          // A barcode or part number goes into the search beside the button.
          onCode={(code) => {
            onClose();
            setFilters({ q: code });
          }}
          onPart={(code) => {
            onClose();
            router.push(stickerPath(code));
          }}
          onNew={(draft) => {
            onClose();
            if (!handOver(draft)) router.push("/inventory");
          }}
          onTook={() => setTaken((n) => n + 1)}
          onClose={onClose}
        />
      ) : (
        <p className="py-16 text-center text-sm text-muted">Couldn&apos;t reach the server.</p>
      )}
    </Dialog>
  );
}

const robotIn = (path: string) => {
  const id = /^\/robots\/([^/]+)/.exec(path)?.[1] ?? "";
  return isUuid(id) ? id : null;
};
