"use client";

import { useActionState, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { MACHINES } from "@/config/machines";
import { useMaterials } from "@/components/shell/MaterialColors";
import { addManualPart } from "@/app/(app)/parts-actions";
import { MaterialPicker } from "./fields";
import { pickMaterial } from "./options";
import { safeAction } from "@/lib/safeAction";

// FRCBOM's "Add Manual Part" dialog (ref §2b), opened from the BOM's right-click menu (Harel,
// 2026-12-21: no button on the toolbar).
export function ManualPartDialog({ systemId, open, onClose }: { systemId: string; open: boolean; onClose: () => void }) {
  const materials = useMaterials();
  const setOpen = (o: boolean) => !o && onClose();
  const [formKey, setFormKey] = useState(0);
  const [material, setMaterial] = useState<string | null>(null);
  const picked = pickMaterial(materials, material);
  const [state, action, pending] = useActionState(
    async (prev: { error?: string } | undefined, formData: FormData) => {
      const result = await safeAction(() => addManualPart(systemId, prev, formData));
      if (!result.error) {
        setOpen(false);
        setFormKey((k) => k + 1);
        setMaterial(null);
      }
      return result;
    },
    undefined,
  );

  const machineSelect = (name: string, label: string, stage: "Process" | "PreProcess") => (
    <select name={name} className="input" defaultValue="">
      <option value="">{label} (optional)</option>
      {MACHINES.filter((m) => m.stage === stage).map((m) => (
        <option key={m.id} value={m.id}>
          {m.name}
        </option>
      ))}
      {name === "process1" && <option value="cots">COTS (bought)</option>}
    </select>
  );

  return (
    <>
      <Dialog open={open} onClose={() => setOpen(false)} title="Add Manual Part">
        <form key={formKey} action={action} className="space-y-3">
          <input name="name" required placeholder="Part Name *" className="input" />
          <div className="grid grid-cols-2 gap-3">
            <input name="quantity" type="number" min={0} required defaultValue={1} className="input" aria-label="Quantity" />
            {/* An inventory item, Raw Stock first (the server saves its name as the material), or a
                general material found by searching. */}
            <MaterialPicker value={material} onChange={setMaterial} placeholder="Material (optional)" className="input justify-between" />
            <input type="hidden" name="inventoryItemId" value={picked.inventoryItemId ?? ""} />
            <input type="hidden" name="material" value={picked.inventoryItemId ? "" : (picked.material ?? "")} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {machineSelect("process1", "Process 1", "Process")}
            {machineSelect("process2", "Process 2", "Process")}
          </div>
          <input name="drawingUrl" type="url" placeholder="Drawing PDF link (optional, https://…)" className="input" />
          {state?.error && <p className="text-sm text-rose-700">{state.error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button className="btn-primary" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
