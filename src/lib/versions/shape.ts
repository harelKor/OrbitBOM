import "server-only";
import { isNoAnswer, OnshapeError, UnreachableError, type OnshapeClient } from "@/lib/onshape/client";
import { cachedPayloads, keepPayload, studioStates } from "@/lib/onshape/studioRevs";
import { centreKey, centreOf } from "./moves";

// A part's shape fingerprint: its volume, surface area and principal moments of inertia, from
// Onshape's mass properties. None of these change when a part only moves, is re-generated with
// a new partId (a derived or re-inserted Part Studio) or sits in a newer Onshape version, so
// equal fingerprints mean fab makes the same part. A moved hole changes the inertia.
// Keyed like mvKey: did|eid|partId.

type Body = { volume?: number[]; periphery?: number[]; principalInertia?: number[]; centroid?: number[]; hasMass?: boolean };
type MassProperties = { bodies?: Record<string, Body> };

const round = (n: number) => (Math.abs(n) < 1e-15 ? "0" : n.toPrecision(6));

export function fingerprint(b: Body): string | null {
  const volume = b.volume?.[0];
  const area = b.periphery?.[0];
  if (volume === undefined || area === undefined) return null;
  const inertia = b.hasMass === false ? [] : [...(b.principalInertia ?? [])].sort((x, y) => x - y);
  return [volume, area, ...inertia].map(round).join(",");
}

export const shapeKey = (did: string, eid: string, partId: string) => `${did}|${eid}|${partId}`;

// Fingerprints of the given parts, one mass-properties call per Part Studio, a few at a time.
// `studios` maps a studio path (d/<did>/<wvm>/<id>/e/<eid>) to its part ids. A Part Studio that
// fails is left out: its parts count as unchanged in shape. When Onshape gives no answer (isNoAnswer)
// the check stops and says why: "Up to date" would be a guess. What was read is kept for the next try.
// Each Part Studio's answer is kept under its revision (studioRevs.ts): a Part Studio nobody
// edited since the last check costs no call, so a workspace system's check pays 1 elements call
// per document plus the Part Studios that really changed.
// `pinned`: workspace microversions just read (studioRevs.ts studioRevisions).
export async function shapeFingerprints(client: OnshapeClient, studios: Map<string, string[]>, pinned: Record<string, string> = {}): Promise<Record<string, string>> {
  const { out, queue, states, kept } = await fingerprintQueue(client, studios, pinned);
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [path, partIds] = next;
      const [, did, , , , eid] = path.split("/");
      const query = partIds.map((id) => `partId=${encodeURIComponent(id)}`).join("&");
      try {
        const mp = await client.json<MassProperties>(`partstudios/${path}/massproperties?massAsGroup=false&${query}`);
        const sigs: Record<string, string> = {};
        for (const [partId, body] of Object.entries(mp.bodies ?? {})) {
          const sig = fingerprint(body);
          if (!sig) continue;
          sigs[partId] = out[shapeKey(did, eid, partId)] = sig;
          const centre = centreOf(body);
          if (centre) sigs[centreKey(partId)] = centre;
        }
        const state = states.get(path);
        if (state) await keepPayload(sigsKey(state), { ...kept.get(sigsKey(state)), ...sigs });
      } catch (err) {
        // One heavy Part Studio that times out, read at a version: its parts are listed as not compared
        // (checkSystem), so it doesn't hold up the whole system. In a workspace nothing would say so.
        if (err instanceof UnreachableError && path.split("/")[2] !== "w") continue;
        if (!(err instanceof OnshapeError) || isNoAnswer(err)) {
          queue.length = 0; // the rest would fail the same way
          throw err;
        }
      }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return out;
}

// What shapeFingerprints would ask Onshape for: the kept fingerprints, and the Part Studios still
// to read (1 mass-properties call each). Reading the Part Studios' revisions may cost the element
// lists (1 per workspace or new version), which are kept.
async function fingerprintQueue(client: OnshapeClient, studios: Map<string, string[]>, pinned: Record<string, string>) {
  const out: Record<string, string> = {};
  const queue: [string, string[]][] = [];
  if (!studios.size) return { out, queue, states: new Map<string, string | null>(), kept: new Map<string, Record<string, string>>() };
  const states = await studioStates(client, studios.keys(), pinned);
  const kept = await cachedPayloads<Record<string, string>>([...states.values()].flatMap((s) => (s ? [sigsKey(s)] : [])));
  for (const [path, partIds] of studios) {
    const [, did, , , , eid] = path.split("/");
    const state = states.get(path);
    const have = state ? kept.get(sigsKey(state)) : undefined;
    const missing = [...new Set(partIds)].filter((id) => !have?.[id]);
    for (const id of partIds) if (have?.[id]) out[shapeKey(did, eid, id)] = have[id];
    if (missing.length) queue.push([path, missing]);
  }
  return { out, queue, states, kept };
}

// The update popup's exact count (update cost): how many mass-properties calls shapeFingerprints
// will make for these Part Studios.
export async function pendingFingerprints(client: OnshapeClient, studios: Map<string, string[]>, pinned: Record<string, string> = {}): Promise<number> {
  return (await fingerprintQueue(client, studios, pinned)).queue.length;
}

export const sigsKey = (state: string) => `shape-sigs:${state}`;
