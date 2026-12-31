"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { NowStrip } from "./NowStrip";

// The strip, with a tap on a member opening their day.
export function NowSection({ systems }: { systems: Record<string, string> }) {
  const router = useRouter();
  const params = useSearchParams();
  return (
    <NowStrip
      systems={systems}
      onPick={(id) => {
        const next = new URLSearchParams(params.toString());
        next.set("member", id);
        router.push(`/activity?${next}`, { scroll: false });
      }}
    />
  );
}
