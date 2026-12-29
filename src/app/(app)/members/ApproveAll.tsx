"use client";

import { useTransition } from "react";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { safeAction } from "@/lib/safeAction";
import { approveRequests } from "./actions";

// Everyone waiting in as Build with one press, for a briefing where twenty people sign in at once. It
// asks first and names them: whoever is on that list gets in.
export function ApproveAll({ people }: { people: { id: string; name: string }[] }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn"
      disabled={pending}
      onClick={async () => {
        const yes = await askConfirm({
          title: `Let ${people.length} people in on the Build Team?`,
          body: (
            <>
              <p>Anyone for the CAD Team is approved first, on their own line.</p>
              <ul translate="no" className="mt-2 max-h-[40dvh] overflow-y-auto">
                {people.map((p) => (
                  <li key={p.id} dir="auto">{p.name}</li>
                ))}
              </ul>
            </>
          ),
          confirm: "Let them in",
        });
        if (!yes) return;
        start(async () => {
          const r = await safeAction(() => approveRequests(people.map((p) => p.id), "build"));
          if (r.error) toast(r.error, true);
          else if (r.approved) toast(r.approved === 1 ? "1 person is on the Build Team" : `${r.approved} people are on the Build Team`);
        });
      }}
    >
      All as Build
    </button>
  );
}
