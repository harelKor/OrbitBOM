import Link from "next/link";
import { notFound } from "next/navigation";
import { partTitle } from "@/components/bom/types";
import { ReviewView } from "@/components/review/ReviewView";
import { requireProjectMember } from "@/lib/projectAccess";
import { listInventoryNames } from "@/lib/data/inventory";
import { listRobotParts } from "@/lib/data/parts";
import { getRobot } from "@/lib/data/robots";
import { listInventoryReviews } from "@/lib/review/inventory";
import { listRobotReviews } from "@/lib/review/review";
import { isUuid } from "@/lib/uuid";

export const metadata = { title: "AI review · OrbitParts" };

// To Review: parts whose material, processes or type were set automatically, by Suggest setup
// or by a member's Claude, and suggested inventory links, waiting for their designer to approve
// or reject; and a Claude's edits to inventory items and new categories (shared by every robot).
export default async function ReviewPage({ params }: { params: Promise<{ robotId: string }> }) {
  const { robotId } = await params;
  if (!isUuid(robotId)) notFound();
  await requireProjectMember(robotId);
  // All in one round: the robot's own read only decides the 404.
  const [data, parts, reviews, inventory, inventoryReviews] = await Promise.all([
    getRobot(robotId),
    listRobotParts(robotId),
    listRobotReviews(robotId),
    listInventoryNames(),
    listInventoryReviews(),
  ]);
  if (!data) notFound();
  const byPart = new Map(parts.map((p) => [p.id, p]));
  // An inventory link shows the item's name, not its id.
  const itemName = new Map(inventory.map((i) => [i.id, i.name]));
  const named = (changes: (typeof reviews)[number]["changes"]) => {
    const c = changes.inventoryItemId;
    if (!c) return changes;
    const name = (v: unknown) => (typeof v === "string" ? (itemName.get(v) ?? "removed item") : v);
    return { ...changes, inventoryItemId: { from: name(c.from), to: name(c.to) } };
  };
  const items = reviews.flatMap((r) => {
    const part = byPart.get(r.partId);
    if (!part) return [];
    // A change waiting for Approve shows like an applied one, from the part's value now.
    // A suggested name (Robot A's letter bump) shows from the name the part goes by now.
    const waiting = Object.entries(r.pending).map(([f, to]) => [f, { from: f === "displayName" ? partTitle(part) : ((part as unknown as Record<string, unknown>)[f] ?? null), to }] as const);
    const changes = { ...r.changes, ...Object.fromEntries(waiting) };
    return [{ part, source: r.source, reason: r.reason, changes: named(changes), pending: Object.keys(r.pending), at: r.createdAt.toISOString(), batchId: r.batchId, memberName: r.memberName, aiName: r.aiName }];
  });

  const typeWarnings = parts.filter((p) => p.typeWarning);

  return (
    <div className="space-y-5">
      <div>
        <div translate="no" className="text-xs font-semibold tracking-wide text-subtle uppercase">{data.robot.name}</div>
        <h1 className="display text-3xl text-accent">AI review</h1>
      </div>
      {typeWarnings.length > 0 && (
        // A COTS-typed part that is really made (lib/parts/dataChecks.ts): a warning only, fixed
        // on the part itself (audit 2026-11-20).
        <section aria-label="Type check" className="space-y-2 rounded-xl border border-amber-400/60 bg-amber-500/5 p-4">
          <h2 className="flex items-center gap-2 text-lg font-bold text-fg">
            Type check
            <span className="rounded-full bg-amber-500 px-2 py-0.5 font-mono text-xs font-semibold text-slate-950 tabular-nums">{typeWarnings.length}</span>
          </h2>
          <ul className="space-y-1.5">
            {typeWarnings.map((p) => (
              <li key={p.id} className="min-w-0 text-sm">
                <Link href={`/robots/${data.robot.id}/systems/${p.systemId}#part-${p.id}`} className="font-semibold text-fg hover:text-accent">
                  {partTitle(p)}
                </Link>
                <span className="text-subtle"> · {p.systemName}</span>
                <p className="text-xs text-fg-2">{p.typeWarning}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      <ReviewView robotId={data.robot.id} systems={data.systems.map((s) => ({ id: s.id, name: s.name }))} items={items} inventory={inventoryReviews} />
    </div>
  );
}
