import { asc, desc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { linkedAt } from "@/lib/panel/linked";
import { onshapeUrl, parseOnshapeUrl, type OnshapeRef } from "@/lib/onshape/url";
import { branchRobotLabel, isPrototypes } from "@/config/robotKinds";
import { keptDocVersions } from "@/lib/versions/docVersions";
import { ReplaceBasepartForm, SyncBasepartForm } from "./BasepartForms";
import { Head } from "./Head";
import { LinkAssemblyForm } from "./LinkAssemblyForm";
import { PanelHome } from "./PanelHome";
import { PrototypeStudioForm } from "./PrototypeStudioForm";
import { panelPlace } from "./place";
import { PanelSignIn } from "./PanelSignIn";

// Linking runs the first Update BOM in the same request, then the new system's thumbnails in after().
export const maxDuration = 300;

const { robots, systems } = schema;

// The right panel of an Onshape assembly or Part Studio (plan §4). Onshape opens it as
// /onshape/panel?server={$server}&documentId={$documentId}&workspaceOrVersion={$workspaceOrVersion}&workspaceOrVersionId={$workspaceOrVersionId}&elementId={$elementId}
// (the older ...&workspaceId={$workspaceId} still works), with &kind=partstudio from the Part
// Studio extension. Linked, it shows PanelHome (Harel, 2026-11-09); a Basepart shows its own home (Harel, 2026-11-12). Otherwise (Harel, 2026-11-12):
//   - a Part Studio: Sync as prototype when there is a Prototypes entry (Harel, 2026-12-20: its BOM
//     and 3D straight from the Part Studio), and Sync as system Basepart (admins: also Sync as
//     robot Basepart);
//   - an assembly in the same document as a system's Basepart Part Studio: only Replace as system
//     Basepart; in the robot's Basepart document admins get Replace as robot Basepart, with the
//     robot's Final below it (the robot Final lives in that document too);
//   - any other assembly: Sync as system Final (admins: also Sync as robot Final), or Batch Layouts.
export default async function OnshapePanelPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const place = panelPlace(await searchParams);
  const body = await panelBody(place.ref, place.query, place.kind);
  const member = await getMember(); // kept for the request
  const linked = body && typeof body === "object" && "type" in body && body.type === PanelHome;
  if (linked) return <div className="text-sm">{body}</div>;
  // Insert (Harel, 2026-11-21) works in any Part Studio or assembly, linked or not.
  return (
    <div className="text-sm">
      <Head title="OrbitParts" name={place.ref?.eid ? "This tab isn't linked yet" : null} />
      <div className="space-y-3 p-3">
        {member && place.ref?.wvm === "w" && place.ref.eid && <h2 className="px-1 font-semibold">What is this tab?</h2>}
        {body}
        {place.ref?.eid && (
          <Link href={`/onshape/panel/insert?${place.query}`} className="btn flex min-h-11 w-full items-center justify-center active:scale-[0.98]">
            Insert parts from a robot or the shelf
          </Link>
        )}
      </div>
    </div>
  );
}

const inDoc = (url: string | null, ref: OnshapeRef) => (url ? parseOnshapeUrl(url)?.did === ref.did : false);

async function panelBody(ref: ReturnType<typeof parseOnshapeUrl>, query: string, kind: "partstudio" | "assembly") {
  if (!ref?.eid) return <p className="text-muted">Open this panel from an Onshape assembly or Part Studio.</p>;
  const member = await getMember();
  if (!member) return <PanelSignIn />;

  const [systemRows, robotRows] = await Promise.all([
    db
      .select({
        id: systems.id,
        name: systems.name,
        robotId: systems.robotId,
        assemblyUrl: systems.assemblyUrl,
        basepartUrl: systems.basepartUrl,
        basepartKind: systems.basepartKind,
        basepartStudioUrl: systems.basepartStudioUrl,
        folder: robots.folder,
        kind: robots.kind,
      })
      .from(systems)
      .innerJoin(robots, eq(robots.id, systems.robotId))
      .orderBy(sql`${robots.folder} is not distinct from 'old'`, desc(robots.year), asc(systems.name)),
    db
      .select({
        id: robots.id,
        name: robots.name,
        folder: robots.folder,
        kind: robots.kind,
        mainAssemblyUrl: robots.mainAssemblyUrl,
        basepartUrl: robots.basepartUrl,
        basepartKind: robots.basepartKind,
        basepartStudioUrl: robots.basepartStudioUrl,
        layoutsDid: robots.layoutsDocumentId,
      })
      .from(robots)
      .orderBy(sql`${robots.folder} is not distinct from 'old'`, desc(robots.year), asc(robots.name)),
  ]);

  // Linked already: a system's or the robot's Final, or its Basepart (the Part Studio stays linked
  // after its assembly replaced it, for its Geometry and comments).
  const kept = ref.wvm === "v" ? await keptDocVersions(ref.did) : null;
  const finals = linkedAt(systemRows, (s) => [s.assemblyUrl], (s) => s.kind, ref, kept);
  const final = finals.hit;
  if (final) return <PanelHome robotId={final.robotId} systemId={final.id} query={query} did={ref.did} model="final" />;
  // A Basepart on both robots' branches is this branch's robot's, so its comments go on the right one
  // (Harel, 2026-12-29); linked on one of them only, it's that one's, as before.
  const bases = linkedAt(systemRows, (s) => [s.basepartUrl, s.basepartStudioUrl], (s) => s.kind, ref, kept);
  const base = bases.hit ?? bases.other;
  if (base) return <PanelHome robotId={base.robotId} systemId={base.id} query={query} did={ref.did} model="basepart" />;
  const mains = linkedAt(robotRows, (r) => [r.mainAssemblyUrl], (r) => r.kind, ref, kept);
  const main = mains.hit;
  if (main) return <PanelHome robotId={main.id} systemId={null} query={query} did={ref.did} model="final" />;
  const robotBases = linkedAt(robotRows, (r) => [r.basepartUrl, r.basepartStudioUrl], (r) => r.kind, ref, kept);
  const robotBase = robotBases.hit ?? robotBases.other;
  if (robotBase) return <PanelHome robotId={robotBase.id} systemId={null} query={query} did={ref.did} model="basepart" />;

  const what = kind === "partstudio" ? "Part Studio" : "assembly";
  // Linking keeps the element's workspace, which a version view doesn't give.
  if (ref.wvm !== "w") return <p className="text-muted">This {what} isn&apos;t linked yet. Open the document&apos;s workspace (not a version) to link it to a robot.</p>;

  const active = robotRows.filter((r) => r.folder !== "old");
  const activeIds = new Set(active.map((r) => r.id));
  const robotChoices = active.map(({ id, name }) => ({ id, name }));
  // Linked on the other robot's branch: say whose, and pick the other robot (Robot B → Robot A).
  const robotName = new Map(robotRows.map((r) => [r.id, r.name]));
  const otherRobot = robotRows.find((r) => r.id === (finals.other?.robotId ?? mains.other?.id));
  const otherBranch = otherRobot
    ? {
        label: `${branchRobotLabel(otherRobot.kind) ?? otherRobot.name}'s ${finals.other?.name ?? "robot Final"}`,
        robotId: active.find((r) => branchRobotLabel(r.kind) && r.kind !== otherRobot.kind)?.id ?? null,
        name: finals.other?.name ?? null,
      }
    : undefined;
  const url = onshapeUrl(ref);

  if (kind === "partstudio") {
    const entries = active.filter((r) => isPrototypes(r.kind)).map(({ id, name }) => ({ id, name }));
    const basepart = (
      <SyncBasepartForm
        studioUrl={url}
        query={query}
        robots={robotChoices}
        systems={systemRows.filter((s) => activeIds.has(s.robotId) && !s.basepartUrl).map(({ id, name, robotId }) => ({ id, name, robotId }))}
        isAdmin={member.isAdmin}
        onshapeConnected={member.onshapeConnected}
        first={!entries.length}
      />
    );
    if (!entries.length) return basepart;
    const entryIds = new Set(entries.map((e) => e.id));
    return (
      <div className="space-y-2">
        <PrototypeStudioForm
          studioUrl={url}
          query={query}
          entries={entries}
          prototypes={systemRows.filter((s) => entryIds.has(s.robotId) && !s.assemblyUrl).map(({ id, name, robotId }) => ({ id, name, robotId }))}
          onshapeConnected={member.onshapeConnected}
        />
        {basepart}
      </div>
    );
  }

  const replaceSystems = systemRows
    .filter((s) => activeIds.has(s.robotId) && s.basepartKind === "partstudio" && inDoc(s.basepartUrl, ref))
    .map((s) => ({ id: s.id, name: s.name, robotName: robotName.get(s.robotId) ?? "Robot" }));
  const replaceRobots = member.isAdmin ? active.filter((r) => r.basepartKind === "partstudio" && inDoc(r.basepartUrl, ref)).map(({ id, name }) => ({ id, name })) : [];
  if (replaceSystems.length) return <ReplaceBasepartForm assemblyUrl={url} query={query} systems={replaceSystems} robots={replaceRobots} />;

  const linkForm = (first: boolean) => (
    <LinkAssemblyForm
      assemblyUrl={url}
      query={query}
      documentUrl={onshapeUrl({ baseUrl: ref.baseUrl, did: ref.did, wvm: ref.wvm, wvmid: ref.wvmid })}
      robots={robotChoices}
      systems={systemRows.filter((s) => activeIds.has(s.robotId) && !s.assemblyUrl).map(({ id, name, robotId }) => ({ id, name, robotId }))}
      layoutsFor={active.filter((r) => r.layoutsDid === ref.did).map((r) => r.name)}
      onshapeConnected={member.onshapeConnected}
      isAdmin={member.isAdmin}
      first={first}
      otherBranch={otherBranch}
    />
  );
  if (replaceRobots.length)
    return (
      <div className="space-y-2">
        <ReplaceBasepartForm assemblyUrl={url} query={query} systems={[]} robots={replaceRobots} />
        {linkForm(false)}
      </div>
    );
  return linkForm(true);
}
