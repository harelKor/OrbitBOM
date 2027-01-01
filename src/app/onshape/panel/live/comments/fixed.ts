import type { LiveComment } from "@/lib/panel/live";
import type { Bridge } from "../useBridge";

// The Onshape version open now, for "Fixed in V12", when it's of the comment's own document. Null on a workspace: the
// server then takes the newest version it knows ("V12 +").
export async function versionHere(b: Bridge, c: Pick<LiveComment, "partKey">): Promise<{ id: string; name: string } | null> {
  const p = b.place;
  if (b.bridge < 2 || p?.wvm !== "v" || (c.partKey && !c.partKey.startsWith(`${p.did}:`))) return null;
  const v = (await b.ask("call", { method: "GET", path: `/documents/d/${p.did}/versions/${p.wvmid}` }).catch(() => null)) as { name?: string } | null;
  return v?.name ? { id: p.wvmid, name: v.name } : null;
}
