import Link from "next/link";
import { Suspense } from "react";
import { AutoRefresh } from "@/components/bom/AutoRefresh";
import { BomView } from "@/components/bom/BomView";
import type { InventoryName } from "@/components/bom/BomContext";
import { ManualPartButton } from "@/components/bom/ManualPartButton";
import type { CardPart } from "@/components/bom/types";
import { UpdateSystem } from "@/components/versions/UpdateSystem";
import { VersionsWindow } from "@/components/versions/VersionsWindow";
import { REFRESH } from "@/config/refresh";
import { listComments } from "@/lib/data/cadReview";
import { listSystemMerges } from "@/lib/data/parts";
import { isActive } from "@/lib/reviews/status";
import { loadDraft } from "@/lib/versions/detect";
import { listVersions } from "@/lib/versions/history";
import { loadVersionTags } from "@/lib/versions/tags";

// A Project's parts on its dashboard (Harel, 2026-12-13): it has no systems, so the BOM of its one
// hidden system (lib/projects.ts) sits here with that system's tools: Versions, Update System, the
// CAD chip, Release, Bulk edit, Merge, Drawings, Suggest and + Manual part, as on a system page.
export async function ProjectBom({
  robotId,
  system,
  parts,
  inventory,
  isAdmin,
  spares,
}: {
  robotId: string;
  system: { id: string; assemblyUrl: string | null; lastSyncedAt: Date | null };
  parts: CardPart[];
  inventory: InventoryName[];
  isAdmin: boolean;
  spares: boolean;
}) {
  const [merges, draft, versions, versionList, comments] = await Promise.all([listSystemMerges(system.id), loadDraft(system.id), loadVersionTags(system.id), listVersions(system.id), listComments(system.id)]);
  const thumbs = Object.fromEntries(parts.map((p) => [p.id, p.thumbUrl]));
  const open = comments.filter((c) => isActive(c.state));
  const waiting = comments.filter((c) => c.state === "to_check").length;
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="text-lg font-semibold">Parts</h2>
        {system.assemblyUrl && (
          <>
            <Suspense>
              <VersionsWindow systemId={system.id} list={versionList} thumbs={thumbs} />
              <UpdateSystem systemId={system.id} draft={draft} lastSyncedAt={system.lastSyncedAt} thumbs={thumbs} latest={versions.latest && { id: versions.latest.id, label: versions.latest.label }} comments={open} />
            </Suspense>
            <Link
              href={`/robots/${robotId}/cad-review`}
              className="press inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-sm font-semibold text-fg-2 hover:border-accent/50 hover:text-fg active:scale-[0.98] pointer-coarse:min-h-9"
            >
              CAD
              {open.length > 0 && <span className="rounded-full bg-amber-500/15 px-1.5 text-xs text-amber-600 tabular-nums">{open.length} open</span>}
              {waiting > 0 && <span className="rounded-full bg-sky-500/15 px-1.5 text-xs text-sky-600 tabular-nums">{waiting} to approve</span>}
            </Link>
            <a href={system.assemblyUrl} target="_blank" rel="noreferrer" className="text-sm text-subtle hover:text-fg">
              Open in Onshape ↗
            </a>
          </>
        )}
      </div>
      {system.assemblyUrl && REFRESH.openPages && <AutoRefresh systemId={system.id} />}
      <BomView parts={parts} inventory={inventory} isAdmin={isAdmin} merges={merges} mergeSystemId={system.id} robotId={robotId} allowRelease versions={versions} spares={spares} toolbar={<ManualPartButton key="manual-part" systemId={system.id} />} />
      {parts.length === 0 && (
        <p className="rounded-lg border border-dashed border-line-strong p-8 text-center text-sm text-muted">
          {system.assemblyUrl ? "No parts yet. The CAD Team clicks Update System to pull this project\u2019s parts from Onshape." : "No parts yet. Give the project its Onshape assembly in its settings (the gear on its card, Edit mode), or add manual parts."}
        </p>
      )}
    </section>
  );
}
