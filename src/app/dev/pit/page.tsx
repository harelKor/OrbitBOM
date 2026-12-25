"use client";

import { PitView } from "@/components/pit/PitView";
import { ModeProvider } from "@/components/shell/ModeContext";
import { Toaster } from "@/components/ui/Toaster";
import { ConfirmHost } from "@/components/ui/useConfirm";
import type { PitEvent, PitLine } from "@/lib/data/pit";
import type { SpareState } from "@/lib/pit/spares";

// The Pit page on a made-up list, since local dev has no sign-in here: saving does nothing.
// Development only.
const EVENT: PitEvent = { id: "00000000-0000-4000-8000-000000000001", name: "District event 1", startsOn: "2027-03-02", robotId: null, robotName: "Robot A", closed: false };
const spare = (over: Partial<SpareState>): SpareState => ({ need: 2, ready: 2, coming: [], match: "same", why: null, spare: "V14", robot: "V14", remaking: false, ...over });
let n = 0;
const line = (over: Partial<PitLine> & Pick<PitLine, "name">): PitLine => ({ key: `l${n++}`, id: null, partId: null, itemId: null, list: "tools", section: null, amount: null, box: null, photoUrl: null, thumbUrl: null, ticks: {}, spare: null, ...over });
const bom = (name: string, section: string, s: Partial<SpareState>, over: Partial<PitLine> = {}) => line({ name, section, list: "spares", partId: "00000000-0000-4000-8000-000000000002", amount: String(s.need ?? 2), spare: spare(s), ...over });
const at = "2027-02-27T16:20:00Z";
const LINES: PitLine[] = [
  bom("Intake side plate", "100 Intake", {}, { box: "Spares box 1", ticks: { packed: { by: "Dana Levi", at }, checked: { by: "Noam Bar", at } }, thumbUrl: "/categories/aluminum-plates.png" }),
  bom("Intake roller hub, long version with the bearing pocket", "100 Intake", { ready: 0, match: "different", spare: "V10" }),
  bom("Pivot shaft", "200 Arm", { ready: 1, coming: [{ status: "Released", count: 1 }], match: "unknown" }, { thumbUrl: "/categories/shafts.png" }),
  bom("Gearbox plate", "200 Arm", { need: 1, ready: 0, match: "none", remaking: true }),
  bom("HTD belt 5mm", "200 Arm", { match: "bought", spare: null, robot: null }, { thumbUrl: "/categories/belts.png" }),
  line({ name: "Bumper fabric", list: "spares", amount: "a roll" }),
  line({ name: "Allen keys, metric", section: "Hand tools", amount: "2", box: "Drawer 1", ticks: { packed: { by: "Me", at } } }),
  line({ name: "Ratchet spanners", section: "Hand tools", amount: "all kinds", box: "Drawer 1" }),
  line({ name: "מברגת אימפקט", section: "Power tools", amount: "3", box: "Cart" }),
];

export default function DevPit() {
  if (process.env.NODE_ENV === "production") return null;
  return (
    <ModeProvider initial="edit" isAdmin>
      <main className="min-h-screen bg-ink p-4 md:p-6">
        <PitView events={[EVENT]} event={EVENT} lines={LINES} robots={[{ id: "00000000-0000-4000-8000-000000000003", name: "Robot A", spares: true, needs: 5 }]} suggested={null} me="Me" />
      </main>
      <Toaster />
      <ConfirmHost />
    </ModeProvider>
  );
}
