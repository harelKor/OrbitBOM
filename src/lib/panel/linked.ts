import { parseOnshapeUrl, type OnshapeRef } from "@/lib/onshape/url";
import { branchOf, branchVersions } from "@/lib/versions/branches";
import type { keptDocVersions } from "@/lib/versions/docVersions";

// Which system or robot an Onshape tab is linked to: the panel's first page and the extension's strip.

const isAt = (url: string | null, ref: OnshapeRef) => {
  const r = url ? parseOnshapeUrl(url) : null;
  return r?.did === ref.did && r.eid === ref.eid;
};

export type Kept = Awaited<ReturnType<typeof keptDocVersions>>;

// The link of `rows` the panel is on. Robot B and Robot A link the same tab on their own branches
// (plan/onshape-branches.md, Harel 2026-12-16), so a Robot A / B link only counts on its own
// workspace, or on a version of its branch (the kept version list, no call). Anything else matches
// by document and tab, as before. `other`: the tab is linked, but on another robot's branch.
export function linkedAt<T>(rows: T[], urlOf: (r: T) => (string | null)[], kindOf: (r: T) => string | null, ref: OnshapeRef, kept: Kept): { hit?: T; other?: T } {
  const same = rows.filter((r) => urlOf(r).some((u) => isAt(u, ref)));
  if (!same.length) return {};
  const onBranch = (r: T) =>
    urlOf(r).some((u) => {
      const link = u && isAt(u, ref) ? parseOnshapeUrl(u) : null;
      const branch = link ? branchOf(kindOf(r), link) : null;
      if (!link || !branch) return !!link;
      if (ref.wvm === "w") return link.wvmid === ref.wvmid;
      if (ref.wvm === "v" && kept) return branchVersions(kept.all, kept.workspaces, branch).versions.some((v) => v.id === ref.wvmid);
      return false;
    });
  const hit = same.find(onBranch);
  if (hit) return { hit };
  // A version or microversion no branch is known to hold: the first link, as before.
  if (ref.wvm !== "w") return { hit: same[0] };
  return { other: same[0] };
}
