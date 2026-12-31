import "server-only";
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { BudgetError, logCalls, NotConnectedError, onshapeClient, OnshapeError, QuotaError, RateLimitError, TeamBudgetError, UnreachableError, type OnshapeClient } from "./client";
import { cachedPayloads, keepPayload } from "./studioRevs";
import { parseOnshapeUrl } from "./url";

// Rename in Onshape (plan/part-naming.md, Harel 2026-12-19): writes a part's OrbitParts name to its
// Name property in its Part Studio. Only ever on a member's tap, never by itself. Onshape takes
// property writes in a workspace only, so a part the BOM reads at a version is renamed in its
// document's workspace: the system's own (its Robot A / Robot B branch) when the Part Studio is in
// the assembly's document, else the linked document's default one. Part ids stay the same across
// versions. 1 call per part; once ever, 1 to learn the Name property's id, and once per linked
// document, 1 for its workspace. No new Onshape version is made: the BOM sees the name at its
// next check (at the next version for a system that follows versions), and the check pairs the
// part by `pushed_name` (sync/merge.ts) instead of seeing a removed part and a new one.
// One call per part, not per Part Studio: Onshape's API spec (checked 2026-12-21) has no write on
// `metadata/…/e/{eid}/p` (GET only) and leaves the element-level POST's body untyped, so a
// multi-part `items` write isn't documented. Revisit if Onshape documents one.
// The caller sends 25 parts a call (RenameInOnshape, audit 2026-12-20 Q11); out of calls or not
// connected, it stops and answers `stopped` with what was renamed before.

const { parts, systems } = schema;

const NAME_PROPERTY_KEY = "metadata:name-property";
const workspaceKey = (did: string) => `default-workspace:${did}`;

export type RenameResult = { renamed: number; failed: { id: string; name: string; why: string }[]; calls: number; stopped?: string };

type Meta = { properties?: { name?: string; propertyId?: string }[] };

export async function renameInOnshape(memberId: string, partIds: string[]): Promise<RenameResult> {
  const result: RenameResult = { renamed: 0, failed: [], calls: 0 };
  if (!partIds.length) return result;
  const rows = await db
    .select({ part: parts, assemblyUrl: systems.assemblyUrl })
    .from(parts)
    .leftJoin(systems, eq(systems.id, parts.systemId))
    .where(inArray(parts.id, partIds));

  const kept = await cachedPayloads<string | { id: string }>([NAME_PROPERTY_KEY, ...rows.map((r) => workspaceKey(r.part.sourceDid ?? ""))]);
  let nameProperty = (kept.get(NAME_PROPERTY_KEY) as { id: string } | undefined)?.id ?? null;
  const clients = new Map<string, OnshapeClient>();
  const clientFor = (baseUrl: string) => {
    let c = clients.get(baseUrl);
    if (!c) clients.set(baseUrl, (c = onshapeClient(memberId, baseUrl, { flow: "rename" })));
    return c;
  };

  try {
    for (const { part, assemblyUrl } of rows) {
      const name = part.displayName?.trim();
      const fail = (why: string) => result.failed.push({ id: part.id, name: name ?? part.onshapeName ?? "Part", why });
      if (!name) continue;
      if (part.isManual || part.spareOf || !part.sourceDid || !part.sourceEid || !part.onshapePartId) {
        fail("It isn't a part from Onshape.");
        continue;
      }
      if (name === part.onshapeName && part.pushedName === name) continue;
      const link = assemblyUrl ? parseOnshapeUrl(assemblyUrl) : null;
      if (!link) {
        fail("Its system has no Onshape assembly link.");
        continue;
      }
      const client = clientFor(link.baseUrl);
      try {
        const wid = await workspaceOf(client, part, link, kept);
        const at = `metadata/d/${part.sourceDid}/w/${wid}/e/${part.sourceEid}/p/${encodeURIComponent(part.onshapePartId)}`;
        if (!nameProperty) {
          const meta = await client.json<Meta>(at);
          nameProperty = meta.properties?.find((p) => p.name === "Name")?.propertyId ?? null;
          if (!nameProperty) throw new OnshapeError("Onshape didn't list the part's Name property.");
          await keepPayload(NAME_PROPERTY_KEY, { id: nameProperty });
        }
        await client.json(at, { method: "POST", body: JSON.stringify({ jsonType: "metadata-part", partId: part.onshapePartId, properties: [{ value: name, propertyId: nameProperty }] }) });
        await db.update(parts).set({ pushedName: name }).where(eq(parts.id, part.id));
        result.renamed++;
      } catch (err) {
        if (!(err instanceof OnshapeError)) throw err;
        // Out of calls or not connected: the rest would fail the same way. The parts renamed so far
        // keep their `pushed_name`, and the count goes back with why it stopped.
        if (err instanceof NotConnectedError || err instanceof BudgetError || err instanceof TeamBudgetError || err instanceof QuotaError || err instanceof RateLimitError || err instanceof UnreachableError || err.status === 401) {
          result.stopped = err.message;
          break;
        }
        fail(err.status === 403 ? "Your Onshape account can't edit that document." : err.status === 404 ? "Onshape couldn't find the part in its workspace." : err.message);
      }
    }
  } finally {
    result.calls = [...clients.values()].reduce((n, c) => n + c.calls, 0);
    logCalls("rename", ...clients.values());
  }
  return result;
}

// The workspace a part's Name is written in.
async function workspaceOf(
  client: OnshapeClient,
  part: { sourceDid: string | null; sourceWvm: string | null; sourceWid: string | null },
  link: { did: string; wvm: string; wvmid: string },
  kept: Map<string, string | { id: string }>,
): Promise<string> {
  const did = part.sourceDid!;
  // The assembly's own document: its workspace is this robot's branch.
  if (did === link.did && link.wvm === "w") return link.wvmid;
  if (part.sourceWvm === "w" && part.sourceWid) return part.sourceWid;
  const known = kept.get(workspaceKey(did)) as { id: string } | undefined;
  if (known?.id) return known.id;
  const doc = await client.json<{ defaultWorkspace?: { id?: string } }>(`documents/${did}`);
  const id = doc.defaultWorkspace?.id;
  if (!id) throw new OnshapeError("Onshape didn't say which workspace the part's document has.");
  await keepPayload(workspaceKey(did), { id });
  kept.set(workspaceKey(did), { id });
  return id;
}

// The parts of a list that a Rename in Onshape would write (their name differs from Onshape's,
// or it was never written there): for the button's count.
export const needsRename = (p: { isManual: boolean; spareOf?: string | null; sourceDid: string | null; displayName: string | null; onshapeName: string | null; pushedName?: string | null }) =>
  !p.isManual && !p.spareOf && !!p.sourceDid && !!p.displayName?.trim() && p.displayName.trim() !== p.onshapeName && p.displayName.trim() !== p.pushedName;
