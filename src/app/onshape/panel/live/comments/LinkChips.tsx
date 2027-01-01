"use client";

import type { LiveComment } from "@/lib/panel/live";
import { LinkChip } from "./Chip";
import type { Here } from "./links";

const MOVED_MM = 0.5; // less than this is the two meshes' own slack

// What a comment is linked to, as it is in the open tab now. One that's gone says so: never another edge in its place.
export function LinkChips({ c, links, onPress }: { c: Pick<LiveComment, "anchors">; links: Here[] | null; onPress: (l: Here) => void }) {
  if (!c.anchors.length) return null;
  if (!links) return <p className="text-xs text-muted">Finding what it&apos;s linked to…</p>;
  const word = { face: "This face", edge: "This edge", point: "This corner" };
  return (
    <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
      {links.map((l, k) => {
        const what = word[l.anchor.kind];
        if (l.state === "gone") return <LinkChip key={k} bad text={`${what} is gone`} title="The part changed since the comment was written" />;
        if (l.state === "elsewhere") return <LinkChip key={k} text={l.text} title="Its part isn't in this tab" />;
        if (l.state === "failed") return <LinkChip key={k} bad text={`${l.text} · not read`} title="Onshape didn't send this part. Open the comment again to try again" />;
        return <LinkChip key={k} text={l.moved > MOVED_MM ? `${l.text} · moved ${Math.round(l.moved * 10) / 10} mm` : l.text} title="Show it on the model" onPress={() => onPress(l)} />;
      })}
    </div>
  );
}
