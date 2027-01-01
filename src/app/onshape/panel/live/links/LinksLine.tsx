"use client";

import { shortVersion } from "@/lib/panel/links";
import { useLinks } from "../../links/useLinks";
import type { StripProps } from "../strip";

// The strip's line when something this document takes from has a newer version (Harel, 2027-01-01). Quiet otherwise,
// and nothing is read in documents OrbitParts doesn't know.
export function LinksLine({ b, live, query }: StripProps) {
  const { links } = useLinks(b, !!live?.robot);
  const behind = links?.sources.filter((s) => s.at.behind.length && s.at.newest) ?? [];
  if (!behind.length) return null;
  const [s] = behind;
  const held = s.at.held.filter((v) => s.at.behind.some((l) => l.vid === v.id)).map((v) => shortVersion(v.name));
  return (
    <button onClick={() => b.tell({ type: "open", path: `/onshape/panel/links?${query}` })} className="flex min-h-9 w-full items-baseline gap-1.5 border-b border-line px-3 py-2 text-start text-xs hover:bg-raised">
      <span className="min-w-0 flex-1 truncate">
        <b translate="no">
          {s.name} {shortVersion(s.at.newest!.name)}
        </b>{" "}
        is out, you have <span translate="no">{held.join(", ")}</span>
      </span>
      {behind.length > 1 && <span className="shrink-0 text-muted tabular-nums">+{behind.length - 1}</span>}
      <b className="shrink-0 text-accent">See</b>
    </button>
  );
}
