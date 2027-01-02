import type { AssemblyDefinition } from "@/lib/model/assembly";
import type { Around as AroundAsk, Context } from "./bridge";
import type { Call } from "./linksRun";
import { aroundNow, contextOf, featuresOf, gripOf, isNothing, planOf, tabName, type Around, type StudioFeatures } from "./solid";
import { AT_ORIGIN, type RobotSystem, type Row } from "./wholeRobot";
import { readAssembly, readRows } from "./wholeRobotRun";

// Solid systems' work in Onshape, through the member's own page: none of it costs the team's yearly calls. Every change is
// taken back by the same buttons (Remove, the ticks), as Ctrl+Z doesn't know it.
export type Studio = { did: string; wid: string; eid: string };
export type Line = { call: Call; around: (a: AroundAsk) => Promise<Context[] | true>; parts: () => Promise<{ partId: string; name: string }[]> };
export type Seen = { eid: string; def: AssemblyDefinition; rows: Row[] };
type Say = (what: string) => void;

const asm = (s: Studio, eid: string) => `/assemblies/d/${s.did}/w/${s.wid}/e/${eid}`;
const studioPath = (s: Studio) => `/partstudios/d/${s.did}/w/${s.wid}/e/${s.eid}/features`;

export async function look(line: Line, s: Studio, eid: string, systems: RobotSystem[], fresh = false): Promise<Seen> {
  const def = await readAssembly(line.call, { did: s.did, wid: s.wid, eid });
  return { eid, def, rows: await readRows(line.call, systems, def, fresh) };
}
export const readContext = async (line: Line) => contextOf((await line.around({ do: "read" })) as Context[]);

const insert = (line: Line, s: Studio, eid: string, groups: { transform: number[]; instances: object[] }[]) => line.call("POST", `${asm(s, eid)}/transformedinstances`, { transformGroups: groups });

// `at`: where the robot stands in this tab (4x4, row-major, metres).
export async function start(line: Line, s: Studio, systems: RobotSystem[], want: Around, at: number[] | null, say: Say): Promise<void> {
  say("Putting the systems together");
  const [parts, tabs] = await Promise.all([line.parts(), line.call<{ id: string; name: string }[]>("GET", `/documents/d/${s.did}/w/${s.wid}/elements?elementId=${s.eid}&withThumbnails=false`)]);
  if (!parts.length) throw new Error("Make a part in this tab first: Onshape needs one to put the systems round.");
  const { id: eid } = await line.call<{ id: string }>("POST", `/assemblies/d/${s.did}/w/${s.wid}`, { name: tabName(tabs.find((t) => t.id === s.eid)?.name ?? "") });
  try {
    await insert(line, s, eid, [
      { transform: AT_ORIGIN, instances: [{ documentId: s.did, elementId: s.eid, partId: parts[0].partId, isAssembly: false, isWholePartStudio: false }] },
      { transform: at ?? AT_ORIGIN, instances: planOf(systems.map((system) => ({ system, state: "out", copies: [], at: null, inside: null })), want).insert },
    ]);
    const { own, hold } = gripOf(await readAssembly(line.call, { did: s.did, wid: s.wid, eid }), s);
    if (!own || !hold) throw new Error("Onshape didn't take the systems in. Try again.");
    say("Onshape opens another tab for a moment");
    await line.around({ do: "start", eid, own, hold });
  } catch (e) {
    await remove(line, s, eid).catch(() => {}); // nothing half-made stays
    throw e;
  }
}

// The tab to what's wanted, then the Part Studio to the tab. `missed`: systems that didn't get there.
export async function change(line: Line, s: Studio, context: Context, systems: RobotSystem[], want: Around, at: number[] | null, say: Say): Promise<{ missed: string[] }> {
  say("Changing the systems");
  const plan = planOf((await look(line, s, context.eid, systems, true)).rows, want);
  if (!isNothing(plan)) {
    // The new ones first: if Onshape refuses them, nothing was taken out yet.
    if (plan.insert.length) await insert(line, s, context.eid, [{ transform: at ?? AT_ORIGIN, instances: plan.insert }]);
    if (plan.move.length) await line.call("POST", `/elements/d/${s.did}/w/${s.wid}/e/${context.eid}/updatereferences`, { referenceUpdates: plan.move });
    for (const id of plan.remove) await line.call("DELETE", `${asm(s, context.eid)}/instance/nodeid/${encodeURIComponent(id)}`);
  }
  await line.around({ do: "update", id: context.id });
  const now = aroundNow((await look(line, s, context.eid, systems)).rows);
  return { missed: systems.filter((x) => now[x.id] !== want[x.id]).map((x) => x.name) };
}

// The member's features that use them: taking the systems away leaves those with nothing to stand on.
export const usedBy = async (line: Line, s: Studio) => featuresOf(await line.call<StudioFeatures>("GET", studioPath(s))).users;

export async function remove(line: Line, s: Studio, eid: string): Promise<void> {
  for (const id of featuresOf(await line.call<StudioFeatures>("GET", studioPath(s))).holders) await line.call("DELETE", `${studioPath(s)}/featureid/${encodeURIComponent(id)}`);
  await line.around({ do: "remove", eid });
}
