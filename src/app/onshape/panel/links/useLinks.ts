"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Bridge } from "../live/useBridge";
import { standing, type DocLinks, type KnownSource, type Link, type LinksAnswer, type SentLink, type Standing } from "@/lib/panel/links";
import { each, partsAt, readDoc, readHistory, type Call } from "@/lib/panel/linksRun";

// What the open document takes from others and where it stands, for the strip's line and the Links page. Read through
// the member's own Onshape page; OrbitParts' server keeps the list and says who takes from this one.

export type Source = { did: string; name: string; known: KnownSource | null; links: Link[]; at: Standing };
export type Links = { doc: DocLinks; answer: LinksAnswer; sources: Source[]; others: number }; // `others`: bought parts' documents, never asked about

export const callOf = (ask: Bridge["ask"]): Call => ((method, path, data) => ask("call", { method, path, ...(data === undefined ? {} : { data }) })) as Call;

async function toServer(doc: { did: string; wid: string; docName: string; links?: SentLink[] }): Promise<LinksAnswer> {
  const res = await fetch("/api/panel/links", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(doc) });
  if (res.status === 401) throw new Error("Sign in to OrbitParts first.");
  if (!res.ok) throw new Error("OrbitParts didn't answer. Try again.");
  return res.json() as Promise<LinksAnswer>;
}

const knownAs = (did: string, eids: string[], a: LinksAnswer) => {
  const score = (k: KnownSource) => (eids.includes(k.eid) ? 2 : 0) + (k.systemId === a.here?.systemId ? 1 : 0);
  return a.sources.filter((k) => k.did === did).sort((x, y) => score(y) - score(x))[0] ?? null;
};
export const nameOf = (k: KnownSource, here: LinksAnswer["here"]) => (k.model === "final" ? k.system : k.systemId === here?.systemId ? "Basepart" : `${k.system} Basepart`);

let sent = ""; // the list the server was last given by this page

async function read(call: Call, ws: { did: string; wid: string }, fresh: boolean): Promise<Links> {
  const [doc, answer] = await Promise.all([readDoc(call, ws), toServer({ ...ws, docName: "" })]);
  const fixed = doc.links.filter((l) => l.vid);
  const dids = [...new Set(fixed.map((l) => l.did))];
  // Bought parts stand on a version of their maker's document for good: only what's derived, and the team's own, is followed.
  const followed = dids.filter((did) => fixed.some((l) => l.did === did && l.kind === "derive") || knownAs(did, [], answer));
  const sources = await each(followed, async (did): Promise<Source> => {
    const links = fixed.filter((l) => l.did === did);
    const known = knownAs(did, links.map((l) => l.srcEid), answer);
    const own = did === ws.did;
    const [history, name] = await Promise.all([readHistory(call, did, fresh), known ? nameOf(known, answer.here) : own ? "This document" : call<{ name: string }>("GET", `/documents/${did}`).then((d) => d.name)]);
    return { did, name, known, links, at: standing(links, history, own ? ws.wid : (known?.wid ?? null), known?.newest?.vid ?? null) };
  });
  if (answer.can) await keep(call, doc, sources).catch(() => {}); // it's only said again next time
  return { doc, answer, sources, others: dids.length - followed.length };
}

async function keep(call: Call, doc: DocLinks, sources: Source[]) {
  const of = new Map(sources.map((s) => [s.did, s]));
  const links = await each(doc.links.filter((l) => l.vid && of.has(l.did)), async (l): Promise<SentLink> => {
    const s = of.get(l.did)!;
    // What they take, by name, is only worth an answer for the team's own documents.
    const parts = l.kind === "derive" && s.known ? await partsAt(call, l.did, l.vid!, l.srcEid).catch(() => []) : [];
    const names = parts.filter((p) => l.ids.includes(p.partId)).map((p) => p.name.slice(0, 300));
    return { eid: l.eid, featureId: l.featureId, tab: l.tab.slice(0, 300), name: l.name.slice(0, 300), kind: l.kind, did: l.did, srcEid: l.srcEid, vid: l.vid, version: s.at.held.find((v) => v.id === l.vid)?.name.slice(0, 300) ?? null, parts: names.slice(0, 400) };
  });
  const body = { did: doc.did, wid: doc.wid, docName: doc.name.slice(0, 300), links };
  const word = JSON.stringify(body);
  if (word === sent) return;
  await toServer(body);
  sent = word;
}

// `on`: whether to read at all. Reads when the document opens, when `again` moves, and every few minutes in sight, as
// somebody may have sent a new version.
const EVERY_MS = 5 * 60_000;
export function useLinks(b: Bridge, on: boolean) {
  const { ask, place, again } = b;
  const key = on && place?.wvm === "w" ? `${place.did}/${place.wvmid}` : null;
  const call = useMemo(() => callOf(ask), [ask]);
  const [state, setState] = useState<{ key: string; links: Links | null; error: string | null } | null>(null);
  const [turn, setTurn] = useState(0);
  const [reading, setReading] = useState(false);
  const fresh = useRef(false);
  const reload = useCallback(() => {
    fresh.current = true;
    setReading(true);
    setTurn((n) => n + 1);
  }, []);

  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && setTurn((n) => n + 1), EVERY_MS);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!key) return;
    let live = true;
    const [did, wid] = key.split("/");
    const now = fresh.current;
    fresh.current = false;
    read(call, { did, wid }, now)
      .then((links) => live && setState({ key, links, error: null }))
      // What's on screen stays when a later look fails.
      .catch((e: Error) => live && setState((s) => ({ key, links: s?.key === key ? s.links : null, error: e.message })))
      .finally(() => live && setReading(false));
    return () => {
      live = false;
    };
  }, [call, key, again, turn]);

  const mine = state?.key === key ? state : null;
  return { call, links: mine?.links ?? null, error: mine?.error ?? null, reading: reading || (!!key && !mine), reload };
}
