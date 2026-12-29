"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Dialog } from "@/components/Dialog";
import { toast } from "@/components/ui/Toaster";
import { safeAction } from "@/lib/safeAction";
import { addMaterialToInventory, materialItemDraft } from "@/app/(app)/inventory/actions";

// A typed material the shop doesn't keep (a carbon box tube to lathe) becomes a Raw Stock item,
// the part is linked to it and what's missing goes to the order pages (Harel, 2026-12-21).
export function AddMaterialDialog({ partId, open, onClose }: { partId: string; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [draft, setDraft] = useState<{ name: string; categories: { id: string; label: string }[] } | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [order, setOrder] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!open) return;
    let live = true;
    materialItemDraft(partId).then((d) => {
      if (!live) return;
      if (d.error || !d.name) return setError(d.error ?? "Couldn't read the part.");
      setDraft({ name: d.name, categories: d.categories ?? [] });
      setName(d.name);
      setCategory(d.guess ?? "");
      setError(null);
    });
    return () => {
      live = false;
    };
  }, [open, partId]);

  return (
    <Dialog open={open} onClose={onClose} title="Add to inventory">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!category) return setError("Pick a Raw Stock category.");
          start(async () => {
            const r = await safeAction(() => addMaterialToInventory(partId, { name, category, order }));
            if (r.error) return setError(r.error);
            toast(r.message ?? "Added to the inventory.");
            onClose();
            if (r.href) router.push(r.href);
          });
        }}
      >
        <p className="text-sm text-muted">The shop doesn&rsquo;t keep this material. It becomes a Raw Stock item at 0 in stock and the part takes its stock from it; the part stays made here.</p>
        {draft ? (
          <>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-subtle">Name</span>
              <input className="input w-full" value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-subtle">Raw Stock category</span>
              <select className="input w-full" value={category} onChange={(e) => setCategory(e.target.value)} required>
                <option value="" disabled>
                  Pick one…
                </option>
                {draft.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-h-9 items-center gap-2 text-sm">
              <input type="checkbox" checked={order} onChange={(e) => setOrder(e.target.checked)} className="h-4 w-4" />
              Send what&rsquo;s missing to orders
            </label>
            {order && <p className="text-xs text-muted">Process 1 becomes COTS until the material is here; the part&rsquo;s own processes come after it.</p>}
          </>
        ) : (
          !error && <p className="text-sm text-subtle">Loading…</p>
        )}
        {error && <p className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" disabled={pending || !draft}>
            {order ? "Add and order" : "Add"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
