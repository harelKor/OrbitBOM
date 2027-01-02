import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import Link from "next/link";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { loadRobotReview } from "@/lib/data/cadReview";
import { modelPartsOfRobot } from "@/lib/data/parts";
import { robotModelsBuiltAt } from "@/lib/model/build";
import { insertedHere } from "@/lib/onshape/insert";
import { thumbKey } from "@/lib/onshape/thumbnails";
import { imageUrl } from "@/lib/storage/r2";
import { isUuid } from "@/lib/uuid";
import { newestCadVersions } from "../insert-actions";
import { Head, Said } from "../Head";
import { PanelSignIn } from "../PanelSignIn";
import { panelPlace } from "../place";
import { InsertedHere } from "./InsertedHere";
import { InsertFromRobot } from "./InsertFromRobot";
import { ShelfTab } from "./ShelfTab";
import { robotNotOld } from "@/lib/robotFolders";

const { robots } = schema;

type Tab = "robot" | "shelf" | "here";
const TABS: [Tab, string][] = [
  ["robot", "From robot"],
  ["shelf", "From shelf"],
  ["here", "Inserted here"],
];

// Insert (Harel, 2026-11-21, like FRCDesignLib): parts of a robot's systems or the shelf's library
// parts go into the open Part Studio or assembly at a fixed version. "Inserted here" lists what
// went into this tab. Reads the database only; Insert and Update are the only Onshape calls.
export default async function PanelInsertPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const { ref, query, kind } = panelPlace(params);
  const member = await getMember();
  if (!member)
    return (
      <Said title="Insert parts" query={query}>
        <PanelSignIn />
      </Said>
    );
  if (!ref?.eid)
    return (
      <Said title="Insert parts" query={query}>
        Open this from an Onshape Part Studio or assembly.
      </Said>
    );
  const tab: Tab = params.tab === "shelf" || params.tab === "here" ? params.tab : "robot";
  // The open tab's own robot, by its system too; another one is picked on the page.
  const [own] = !params.robotId && isUuid(params.systemId ?? "") ? await db.select({ id: schema.systems.robotId }).from(schema.systems).where(eq(schema.systems.id, params.systemId!)) : [];
  const robotParam = params.robotId && isUuid(params.robotId) ? params.robotId : (own?.id ?? null);
  const href = (t: Tab) => `/onshape/panel/insert?${query}${robotParam ? `&robotId=${robotParam}` : ""}${t === "robot" ? "" : `&tab=${t}`}`;
  return (
    <div className="flex min-h-dvh flex-col text-sm">
      <Head title="Insert parts" query={query} name={`into this ${kind === "partstudio" ? "Part Studio" : "assembly"}`} />
      <nav className="flex gap-1 border-b border-line px-2">
        {TABS.map(([t, label]) => (
          <Link key={t} href={href(t)} className={`-mb-px flex min-h-10 items-center border-b-2 px-2 text-sm font-semibold ${t === tab ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg"}`} aria-current={t === tab ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      {tab === "here" ? (
        <div className="p-3">
          <InsertedHere query={query} rows={await insertedHere(ref.did, ref.eid)} />
        </div>
      ) : tab === "shelf" ? (
        <ShelfTab query={query} readOnly={ref.wvm !== "w"} />
      ) : (
        await robotTab(query, kind, ref.wvm !== "w", robotParam)
      )}
    </div>
  );
}

async function robotTab(query: string, kind: "partstudio" | "assembly", readOnly: boolean, robotParam: string | null) {
  const active = await db.select({ id: robots.id, name: robots.name }).from(robots).where(robotNotOld).orderBy(desc(robots.year), asc(robots.name));
  const robotId = robotParam ?? (active.length === 1 ? active[0].id : null);
  if (!robotId)
    return (
      <div className="space-y-2 p-3">
        <h2 className="font-semibold">Which robot?</h2>
        {active.map((r) => (
          <Link key={r.id} href={`/onshape/panel/insert?${query}&robotId=${r.id}`} translate="no" className="btn flex min-h-11 w-full items-center active:scale-[0.98]">
            {r.name}
          </Link>
        ))}
      </div>
    );
  const [review, parts, builtAt, finalAt, baseAt] = await Promise.all([loadRobotReview(robotId), modelPartsOfRobot(robotId), robotModelsBuiltAt(robotId), newestCadVersions(robotId, "final"), newestCadVersions(robotId, "basepart")]);
  // The picked parts' pictures in the list below the view (signed links, never cached).
  const ids = [...new Set(parts.map((p) => p.id))];
  const revs = ids.length ? await db.select({ id: schema.parts.id, rev: schema.parts.thumbnailRev }).from(schema.parts).where(and(inArray(schema.parts.id, ids), isNotNull(schema.parts.thumbnailRev))) : [];
  const thumbs = new Map(await Promise.all(revs.map(async (r) => [r.id, await imageUrl(thumbKey(r.id, r.rev!))] as const)));
  return (
    <InsertFromRobot
      query={query}
      robotId={robotId}
      robots={active.some((r) => r.id === robotId) ? active : [{ id: robotId, name: "This robot" }, ...active]}
      target={kind}
      readOnly={readOnly}
      builtAt={builtAt}
      info={Object.fromEntries(parts.map((p) => [p.key, { name: p.name, thumb: thumbs.get(p.id) ?? null }]))}
      newest={{ final: finalAt, basepart: baseAt }}
      systems={review.systems.map((s) => ({ id: s.id, name: s.name, tree: s.tree, modelRef: s.modelRef, basepartTree: s.basepart?.tree ?? [], basepartRef: s.basepart?.modelRef ?? null }))}
    />
  );
}
