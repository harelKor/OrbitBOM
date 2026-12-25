"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { Segmented } from "@/components/ui/Segmented";

// This robot | Both robots on a season's Robot A and Robot B (Harel, 2026-12-24). In the page's
// address, so a reload or a shared link keeps it.
export function RobotsSwitch({ robotId, both }: { robotId: string; both: boolean }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic<"one" | "both">(both ? "both" : "one");
  return (
    <Segmented
      label="Robots shown"
      value={shown}
      onChange={(v) =>
        startTransition(() => {
          setShown(v);
          router.replace(`/robots/${robotId}/inventory${v === "both" ? "?robots=both" : ""}`, { scroll: false });
        })
      }
      options={[
        { value: "one", label: "This robot" },
        { value: "both", label: "Both robots" },
      ]}
    />
  );
}
