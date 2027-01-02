import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { isUuid } from "@/lib/uuid";
import { GeometryForm } from "../BasepartForms";
import { Head, Said } from "../Head";
import { PanelSignIn } from "../PanelSignIn";
import { panelPlace } from "../place";

const { robots, systems } = schema;

// The Onshape panel's Geometry page (Harel, 2026-11-12): which sketches of the Basepart's Part
// Studio the 3D views draw. The list comes from Onshape after the page is up (GeometryPicker).
export default async function PanelGeometryPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const { query } = panelPlace(params);
  const member = await getMember();
  const say = (body: React.ReactNode) => (
    <Said title="Geometry" query={query}>
      {body}
    </Said>
  );
  if (!member) return say(<PanelSignIn />);
  const systemId = isUuid(params.systemId ?? "") ? params.systemId! : null;
  const robotId = !systemId && isUuid(params.robotId ?? "") ? params.robotId! : null;
  const [row] = systemId
    ? await db.select({ name: systems.name, studio: systems.basepartStudioUrl, sketches: systems.basepartSketches }).from(systems).where(eq(systems.id, systemId))
    : robotId
      ? await db.select({ name: robots.name, studio: robots.basepartStudioUrl, sketches: robots.basepartSketches }).from(robots).where(eq(robots.id, robotId))
      : [];
  if (!row?.studio) return say("This Basepart has no Part Studio to take sketches from. Sync its Part Studio as the Basepart first.");
  if (robotId && !member.isAdmin) return say("Only an admin can change the robot's Geometry.");
  return (
    <div className="text-sm">
      <Head title="Geometry" query={query} name={`Basepart · ${row.name}`} />
      <div className="p-3">
        <GeometryForm target={systemId ? "system" : "robot"} id={(systemId ?? robotId)!} query={query} studioUrl={row.studio} initial={row.sketches} />
      </div>
    </div>
  );
}
