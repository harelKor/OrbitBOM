import { notFound } from "next/navigation";
import { myAccess, requireProjectMember } from "@/lib/projectAccess";
import { can } from "@/components/shell/mode";
import type { RobotPair } from "@/components/review/RobotSwitch";
import { loadCadPair, otherComments } from "@/lib/data/cadPair";
import { loadRobotReview } from "@/lib/data/cadReview";
import { listSystemParts, modelPartsOfRobot } from "@/lib/data/parts";
import { basepartLinked, getSystem } from "@/lib/data/robots";
import { listShellRobots } from "@/lib/data/shell";
import { getMode } from "@/lib/mode";
import { robotModelsBuiltAt } from "@/lib/model/build";
import { canApprove, canTick } from "@/lib/reviews/comments";
import { tagComments } from "@/lib/reviews/robots";
import { isUuid } from "@/lib/uuid";
import { loadDraft } from "@/lib/versions/detect";
import { loadVersionTags } from "@/lib/versions/tags";
import { CadReview, type IsolatedExtras } from "./CadReview";

export const metadata = { title: "CAD · OrbitParts" };

// CAD (Harel, 2026-11-10): the whole robot's review screen is CAD's main page. Its left panel has
// a section per system with its picture and Isolate, which scopes the page to that system the way
// its own page did (?system=<id>; the old system pages redirect here). Open comments sit top right,
// a section per system. Reads the database only; Update system and the tree's Refresh are the only
// Onshape calls.
export default async function CadPage({ params, searchParams }: { params: Promise<{ robotId: string }>; searchParams: Promise<{ system?: string | string[]; model?: string | string[] }> }) {
  const [{ robotId }, sp] = await Promise.all([params, searchParams]);
  if (!isUuid(robotId)) notFound();
  const systemId = typeof sp.system === "string" && isUuid(sp.system) ? sp.system : null;
  const [member, mode] = await Promise.all([requireProjectMember(robotId), getMode()]);
  const [robots, review, parts, builtAt, extras, hasBasepart, pair] = await Promise.all([
    listShellRobots(),
    loadRobotReview(robotId),
    modelPartsOfRobot(robotId),
    robotModelsBuiltAt(robotId),
    systemId ? isolatedExtras(robotId, systemId) : null,
    basepartLinked(robotId),
    loadPair(robotId),
  ]);
  const robot = robots.find((r) => r.id === robotId);
  if (!robot) notFound();
  const thumbs = Object.fromEntries(robot.systems.map((s) => [s.id, s.thumbUrl]));
  return (
    <CadReview
      key={robotId}
      robotId={robotId}
      robotName={robot.name}
      robotKind={robot.kind}
      review={pair ? { ...review, comments: tagComments(review.comments, pair.label) } : review}
      pair={pair}
      parts={parts}
      thumbs={thumbs}
      builtAt={builtAt}
      hasBasepart={hasBasepart}
      initialModel={sp.model === "basepart" ? "basepart" : undefined}
      isolatedId={review.systems.some((s) => s.id === systemId) ? systemId : null}
      extras={extras}
      me={{ id: member.id, isAdmin: member.isAdmin, isMentor: member.isMentor, onshape: member.onshapeConnected }}
      canTick={canTick(mode, member)}
      canApprove={canApprove(mode, member)}
      canSync={can(mode, "sync")}
      canCheck={can(mode, "check")}
      canManage={can(mode, "manage")}
    />
  );
}

// The season's other robot and its comments, once Robot A was uploaded; null when it's closed to the member.
async function loadPair(robotId: string): Promise<RobotPair | null> {
  const pair = await loadCadPair(robotId, (await myAccess())?.open ?? null);
  return pair && { ...pair, comments: await otherComments(pair) };
}

// What only an isolated system's panel shows: Update system's draft, the newest version tag and
// the parts' pictures for its Commit window.
async function isolatedExtras(robotId: string, systemId: string): Promise<IsolatedExtras | null> {
  const [data, draft, tags, parts] = await Promise.all([getSystem(robotId, systemId), loadDraft(systemId), loadVersionTags(systemId), listSystemParts(systemId)]);
  if (!data) return null;
  const { system } = data;
  return {
    systemId,
    assemblyUrl: system.assemblyUrl,
    lastSyncedAt: system.lastSyncedAt,
    draft,
    latest: tags.latest && { id: tags.latest.id, label: tags.latest.label },
    partThumbs: Object.fromEntries(parts.map((p) => [p.id, p.thumbUrl])),
  };
}
