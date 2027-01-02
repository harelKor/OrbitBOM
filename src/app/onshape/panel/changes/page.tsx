import { eq } from "drizzle-orm";
import Link from "next/link";
import { db, schema } from "@/db";
import { branchRobotLabel } from "@/config/robotKinds";
import { ModeProvider } from "@/components/shell/ModeContext";
import { Toaster } from "@/components/ui/Toaster";
import { ConfirmHost } from "@/components/ui/useConfirm";
import { getMember } from "@/lib/auth";
import { DENIED, getMode, hasCapability } from "@/lib/mode";
import { parseOnshapeUrl } from "@/lib/onshape/url";
import { robotClosed } from "@/lib/projectAccess";
import { robotScope } from "@/lib/robotScope";
import { isUuid } from "@/lib/uuid";
import { PanelSignIn } from "../PanelSignIn";
import { panelPlace } from "../place";
import { ChangesPage } from "./ChangesPage";

const { robots, systems } = schema;

// Update BOM, Update CAD and Update Basepart beside Onshape's own model (Harel, 2027-01-01), which shows what an update
// changes. Only on the tab that is updated. Reads the database only; the checks are the panel home's own.
export default async function PanelChangesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const { ref, query } = panelPlace(params);
  const say = (text: React.ReactNode) => (
    <div className="space-y-4 p-4 text-sm">
      <Link href={`/onshape/panel?${query}`} className="text-xs text-accent">
        ← Back
      </Link>
      <div className="text-muted">{text}</div>
    </div>
  );
  const member = await getMember();
  if (!member) return say(<PanelSignIn />);
  const systemId = isUuid(params.systemId ?? "") ? params.systemId! : null;
  const basepart = params.model === "basepart";
  const [system] = systemId ? await db.select({ robotId: systems.robotId, name: systems.name, final: systems.assemblyUrl, base: systems.basepartUrl, studio: systems.basepartStudioUrl }).from(systems).where(eq(systems.id, systemId)) : [];
  const robotId = systemId ? system?.robotId : isUuid(params.robotId ?? "") ? params.robotId : null;
  const [robot] = robotId ? await db.select({ name: robots.name, kind: robots.kind, base: robots.basepartUrl, studio: robots.basepartStudioUrl }).from(robots).where(eq(robots.id, robotId)) : [];
  if (!robotId || !robot) return say("That system is gone. Open the page again.");
  if (await robotClosed(robotId)) return say("This project isn't open to you. Ask an admin on the website.");
  if (!(await hasCapability("sync"))) return say(DENIED.sync);
  if (!basepart && !systemId) return say("The whole robot has no update of its own: open a system's Final assembly.");
  const here = (url: string | null | undefined) => ((r) => !!r && r.did === ref?.did && r.eid === ref?.eid)(url ? parseOnshapeUrl(url) : null);
  const from = system ?? robot;
  if (!(basepart ? [from.base, from.studio] : [system?.final]).some(here)) return say(basepart ? "Open the Basepart's own tab to update it." : "Open the system's Final assembly to update it.");
  const go = params.go === "bom" || params.go === "cad" || params.go === "basepart" ? params.go : null;
  return (
    <ModeProvider initial={await getMode()} isAdmin={member.isAdmin}>
      <ChangesPage query={query} eid={ref!.eid!} robotId={robotId} systemId={systemId} basepart={basepart} name={system?.name ?? "Whole robot"} robotName={robot.name} robotLabel={branchRobotLabel(robot.kind)} scope={robotScope(robot.kind, system?.name ?? "Whole robot")} go={go} me={member.name} />
      <Toaster />
      <ConfirmHost />
    </ModeProvider>
  );
}
