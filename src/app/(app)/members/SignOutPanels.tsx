"use client";

import { useTransition } from "react";
import { askConfirm } from "@/components/ui/useConfirm";
import { toast } from "@/components/ui/Toaster";

// Admins: sign every member's OrbitParts panel in Onshape out (plan/panel-signin.md). Google
// sign-in on the site isn't touched.
export function SignOutPanels({ action }: { action: () => Promise<void> }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn"
      disabled={pending}
      onClick={async () => {
        const yes = await askConfirm({
          title: "Sign out all Onshape panels?",
          body: "Everyone has to sign in to the OrbitParts panel in Onshape again. Signing in to this site isn't affected.",
          confirm: "Sign out all",
        });
        if (yes)
          start(async () => {
            await action();
            toast("Every Onshape panel is signed out.");
          });
      }}
    >
      Sign out all Onshape panels
    </button>
  );
}
