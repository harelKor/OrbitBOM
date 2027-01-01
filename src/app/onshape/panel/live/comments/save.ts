"use client";

import type { SnipInput } from "@/lib/reviews/comments";
import { rowsFor, viewAt, type Live } from "@/lib/panel/live";
import { kindOf, NO_NUMBER } from "@/lib/panel/anchors";
import { commentHere } from "../actions";
import type { Bridge } from "../useBridge";
import { entityOfPick, sameFrame } from "./links";
import { viewOf } from "./shot";
import type { Draft } from "./useLinks";

// The comment's own part: the one its first linked edge is on, else the first part picked.
const mainOf = (picks: Draft[]) => picks.find((p) => p.linked || (p.linked === undefined && entityOfPick(p.pick))) ?? picks[0] ?? null;

// What the comment goes on. In the whole robot's assembly a part's comment goes to its system, as on the CAD page.
export function whereOf(live: Live, picks: Draft[]) {
  const pick = mainOf(picks)?.pick ?? null;
  const row = pick?.key && live.link?.model !== "basepart" ? rowsFor(live, pick.key, pick.name)[0] : undefined;
  const systemId = live.link?.systemId ?? row?.systemId ?? null;
  const part = pick?.key ? { key: pick.key, name: row?.name ?? pick.name } : null;
  return { systemId, part, key: pick?.key ?? null, name: part?.name ?? live.systemName };
}

// Saves it, with what's linked (read by now), the picture (uploaded) and the camera it was taken with.
export async function saveHere({ b, live, body, picks, version, snip, camera, assignedTo }: { b: Bridge; live: Live; body: string; picks: Draft[]; version: { id: string; name: string } | null; snip: SnipInput | null; camera: unknown; assignedTo: string | null }) {
  const { systemId, part } = whereOf(live, picks);
  const main = mainOf(picks)?.pick ?? null;
  const same = sameFrame(live, b.place); // its points are the CAD page's own
  const world = same ? (main?.world ?? null) : null;
  const view = !same ? null : b.bridge >= 2 ? await viewOf(b, camera ?? main?.view, world) : main && world ? viewAt(main.view, world) : null;
  return commentHere({
    robotId: live.robot!.id,
    systemId,
    model: live.link?.model ?? "final",
    body,
    part,
    version: systemId ? version : null,
    world,
    local: main?.local ?? null,
    view,
    anchors: picks.flatMap(({ pick, linked }) => {
      const kind = entityOfPick(pick);
      return linked && kind && pick.key ? [{ key: pick.key, kind: kindOf(kind), n: NO_NUMBER, sig: linked.sig, at: linked.at }] : [];
    }),
    snip,
    assignedTo,
  });
}
