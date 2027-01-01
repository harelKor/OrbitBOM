import { eq } from "drizzle-orm";
import Link from "next/link";
import { db, schema } from "@/db";
import { branchRobotLabel, isPrototypes } from "@/config/robotKinds";
import { ModeProvider } from "@/components/shell/ModeContext";
import { Toaster } from "@/components/ui/Toaster";
import { ConfirmHost } from "@/components/ui/useConfirm";
import { getMember } from "@/lib/auth";
import { listSystemParts } from "@/lib/data/parts";
import { DENIED, getMode, hasCapability } from "@/lib/mode";
import { parseOnshapeUrl } from "@/lib/onshape/url";
import { systemClosed } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";
import { PanelSignIn } from "../PanelSignIn";
import { panelPlace } from "../place";
import { NamesPanel } from "./NamesPanel";

const { robots, systems } = schema;

// Naming with Onshape's own model in place of ours (Harel, 2027-01-01: "give parts their numbers on the model"): the
// website's Naming window, narrow, beside the CAD. Reads the database only.
export default async function PanelNamesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const { query } = panelPlace(params);
  const say = (body: React.ReactNode) => <div className="space-y-4 p-4 text-sm">{body}</div>;
  const back = (
    <Link href={`/onshape/panel?${query}`} className="text-xs text-accent">
      ← Back
    </Link>
  );
  const member = await getMember();
  if (!member) return say(<PanelSignIn />);
  const systemId = isUuid(params.systemId ?? "") ? params.systemId! : null;
  const [row] = systemId
    ? await db.select({ name: systems.name, url: systems.assemblyUrl, robotId: robots.id, robot: robots.name, kind: robots.kind, year: robots.year }).from(systems).innerJoin(robots, eq(robots.id, systems.robotId)).where(eq(systems.id, systemId))
    : [];
  if (!systemId || !row) return say(<>{back}<p className="text-muted">Names are given to a system&apos;s parts: open its Final assembly.</p></>);
  if (await systemClosed(systemId)) return say(<>{back}<p className="text-muted">This project isn&apos;t open to you. Ask an admin on the website.</p></>);
  if (!(await hasCapability("draw"))) return say(<>{back}<p className="text-muted">{DENIED.draw}</p></>);
  const [parts, mode] = await Promise.all([listSystemParts(systemId), getMode()]);
  const link = row.url ? parseOnshapeUrl(row.url) : null;
  return (
    <ModeProvider initial={mode} isAdmin={member.isAdmin}>
      <NamesPanel
        query={query}
        robotId={row.robotId}
        robotLabel={branchRobotLabel(row.kind) ?? row.robot}
        setup={{ systemId, year: row.year, systemName: row.name, prototype: isPrototypes(row.kind) }}
        home={link?.wvm === "w" ? { did: link.did, wid: link.wvmid } : null}
        parts={parts}
      />
      <Toaster />
      <ConfirmHost />
    </ModeProvider>
  );
}
