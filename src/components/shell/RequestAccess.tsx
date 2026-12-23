"use client";

import { useTransition } from "react";
import { requestProjectAccess } from "@/app/(app)/robots/accessActions";
import { safeAction } from "@/lib/safeAction";
import { toast } from "@/components/ui/Toaster";

// Asking an admin for a project that isn't the Build Team's (Harel, 2026-12-23): in the window a
// dimmed project opens, and on the page its links lead to.
export function RequestAccess({ robot, isAdmin }: { robot: { id: string; requested?: boolean }; isAdmin: boolean }) {
  const [pending, start] = useTransition();
  return (
    <div className="space-y-4">
      <p className="text-sm text-fg-2">
        {isAdmin
          ? "The Build Team works on its own project. This is what they see: a member asks for access here. Switch to Edit to open the project."
          : robot.requested
            ? "Request sent. It opens here once an admin approves it."
            : "The Build Team works on its own project. An admin can open this one for you."}
      </p>
      <button
        type="button"
        className="btn-primary h-10 w-full justify-center active:scale-[0.98]"
        disabled={pending || isAdmin || robot.requested}
        onClick={() =>
          start(async () => {
            const r = await safeAction(() => requestProjectAccess(robot.id));
            if (r.error) toast(r.error, true);
          })
        }
      >
        {robot.requested ? "Requested" : pending ? "Sending…" : "Request access"}
      </button>
    </div>
  );
}
