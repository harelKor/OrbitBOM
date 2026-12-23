"use client";

import { useTransition } from "react";
import { toast } from "@/components/ui/Toaster";
import { safeAction } from "@/lib/safeAction";
import { endProjectAccess } from "./actions";

// A project opened for one member (Harel, 2026-12-23): pressing its tag ends the access.
export function ProjectTag({ memberId, robotId, name }: { memberId: string; robotId: string; name: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      title={`End access to ${name}`}
      onClick={() =>
        start(async () => {
          const r = await safeAction(() => endProjectAccess(memberId, robotId));
          toast(r.error ?? `Access to ${name} ended.`, !!r.error);
        })
      }
      className="press inline-flex min-h-7 items-center gap-1 rounded-full border border-accent/50 bg-accent/10 px-2.5 text-xs font-medium text-fg-2 hover:border-rose-500 hover:text-rose-600 active:scale-[0.98] disabled:opacity-50 pointer-coarse:min-h-9"
    >
      <span translate="no">{name}</span>
      <span aria-hidden>×</span>
    </button>
  );
}
