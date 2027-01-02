"use client";

import { useEffect, useState } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { LocalTime } from "@/components/ui/LocalTime";

type Who = { name: string; picture: string | null; at: string };

// Who released the part, on the bottom left of its 3D view (Harel, 2027-01-02): their picture, name and the
// day. Nothing until it's known, and nothing for a part nobody released.
export function ReleasedBy({ partId }: { partId: string }) {
  const [who, setWho] = useState<{ id: string; by: Who | null } | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/parts/${partId}/released-by`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { by: Who | null } | null) => live && j && setWho({ id: partId, by: j.by }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [partId]);
  const by = who?.id === partId ? who.by : null;
  if (!by) return null;
  return (
    <span title="Released by" className="pointer-events-none inline-flex max-w-52 min-w-0 animate-pop items-center gap-1.5 rounded-full border border-line-strong bg-surface/90 py-0.5 pr-2.5 pl-0.5 text-xs font-semibold text-fg shadow-sm backdrop-blur-md">
      <Avatar name={by.name} src={by.picture} size={22} />
      <span className="sr-only">Released by</span>
      <bdi translate="no" className="min-w-0 truncate">{by.name}</bdi>
      <span className="shrink-0 font-normal text-muted tabular-nums">
        <LocalTime at={by.at} style="slash" />
      </span>
    </span>
  );
}
