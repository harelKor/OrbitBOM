"use client";

import { useEffect } from "react";
import { SnipEditor } from "@/components/review/Snip";
import type { StripProps } from "../strip";

// A comment's picture over nearly the whole screen, drawn on with the CAD page's own pens (Harel, 2027-01-01).
export function BigSnip({ big, ...editor }: { big: StripProps["big"] } & Omit<React.ComponentProps<typeof SnipEditor>, "full">) {
  useEffect(() => {
    big(true);
    return () => big(false);
  }, [big]);
  return <SnipEditor {...editor} full />;
}
