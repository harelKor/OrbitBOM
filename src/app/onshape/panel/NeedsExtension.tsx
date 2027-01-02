"use client";

import { useEffect, useState } from "react";
import { useBridge } from "./live/useBridge";

// For a page that works on Onshape's own model: what's missing. The extension says hello a moment after a page loads.
export function NeedsExtension() {
  const { bridge } = useBridge();
  const [late, setLate] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLate(true), 1500);
    return () => clearTimeout(t);
  }, []);
  if (bridge === 0 && !late) return <p>Loading…</p>;
  return (
    <p>
      {bridge === 0 ? "This works in the OrbitParts extension for Chrome. " : "This needs the new copy of the OrbitParts extension. "}
      <a href="/extension" target="_blank" rel="noreferrer" className="font-semibold text-accent hover:underline">
        Get it
      </a>
    </p>
  );
}
