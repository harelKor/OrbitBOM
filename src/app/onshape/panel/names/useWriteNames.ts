"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { applyNaming, namedInOnshape } from "@/app/(app)/naming-actions";
import type { CardPart } from "@/components/bom/types";
import { waitsForOnshape } from "@/components/naming/RenameInOnshape";
import { toast } from "@/components/ui/Toaster";
import { studioOf, writeNames, type Match, type Outcome, type Want, type Written } from "@/lib/naming/onModel";
import { safeAction } from "@/lib/safeAction";
import type { Bridge } from "../live/useBridge";

// Names saved in OrbitParts, then written to Onshape from the member's own page. The last run can be put back on
// both sides: Ctrl+Z in Onshape doesn't undo it.
export type NewName = { id: string; name: string; from: string | undefined };
export type Home = { did: string; wid: string } | null; // the system's own document and branch: names are written only there
type Last = { names: { id: string; from: string; to: string }[]; onshape: { id: string; key: string; was: string; to: string }[] };
export type Running = { text: string; n?: number; of?: number } | null;
// What a run wrote (part ids), and what's left to deal with.
export type Result = { written: string[]; other: Outcome["other"]; failed: Outcome["failed"]; note: string | null };

const lastKey = (systemId: string) => `orbit-names-last:${systemId}`;
const readLast = (systemId: string): Last | null => {
  try {
    return JSON.parse(localStorage.getItem(lastKey(systemId)) ?? "null");
  } catch {
    return null;
  }
};
export const rawName = (p: Pick<CardPart, "displayName" | "onshapeName">) => (p.displayName ?? p.onshapeName ?? "").trim();

export function useWriteNames(b: Bridge, { systemId, parts, home, match, renamed }: { systemId: string; parts: CardPart[]; home: Home; match: Map<string, Match>; renamed: (names: { id: string; name: string }[]) => void }) {
  const router = useRouter();
  const [running, setRunning] = useState<Running>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [last, setLast] = useState<Last | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the device's memory isn't there while the server draws
    setLast(readLast(systemId));
  }, [systemId]);
  const keep = (next: Last | null) => {
    setLast(next);
    try {
      if (next && (next.names.length || next.onshape.length)) localStorage.setItem(lastKey(systemId), JSON.stringify(next));
      else localStorage.removeItem(lastKey(systemId));
    } catch {}
  };
  const canWrite = b.bridge >= 2 && !!home && b.place?.wvm === "w" && b.place.did === home.did && b.place.wvmid === home.wid;
  const byId = new Map(parts.map((p) => [p.id, p]));
  // A part this page can write: it's in the open tab, and its Part Studio in this document.
  const reach = (id: string) => canWrite && !!match.get(id) && studioOf(match.get(id)!.key).split(":")[0] === home!.did;
  const wantOf = (id: string, to: string): Want[] => {
    const p = byId.get(id);
    return p && reach(id) ? [{ id, key: match.get(id)!.key, to, expected: [p.onshapeName, p.pushedName, p.displayName].flatMap((n) => (n?.trim() ? [n.trim()] : [])) }] : [];
  };

  // Writes, and tells OrbitParts after each request: a window closed half way leaves nothing unknown.
  const write = async (wants: Want[]): Promise<Outcome> => {
    if (!wants.length) return { written: [], same: [], other: [], failed: [] };
    setRunning({ text: "Writing in Onshape", n: 0, of: wants.length });
    let untold = 0;
    const tellServer = async (list: Written[]) => {
      const r = await safeAction(() => namedInOnshape({ systemId, names: list.map((w) => ({ id: w.id, name: w.to })) }));
      if (r.error) untold += list.length;
    };
    const out = await writeNames((method, path, data) => b.ask("call", { method, path, data }), home!, wants, { done: (n) => setRunning({ text: "Writing in Onshape", n, of: wants.length }), written: tellServer });
    if (untold) toast(`Onshape has the names, but OrbitParts couldn't note it for ${untold}. Press Apply again.`, true);
    b.tell({ type: "again" });
    return out;
  };
  const finish = (out: Outcome, note: string | null = null) => {
    setRunning(null);
    setResult({ written: out.written.map((w) => w.id), other: out.other, failed: out.failed, note });
    router.refresh();
  };
  const onshapeOf = (list: Written[]) => list.filter((w) => w.was !== w.to).map(({ id, key, was, to }) => ({ id, key, was, to }));

  // True once OrbitParts has the names.
  const apply = async (names: NewName[]): Promise<{ id: string; name: string }[] | null> => {
    setResult(null);
    setRunning({ text: "Saving" });
    const was = new Map(names.map((n) => [n.id, rawName(byId.get(n.id) ?? { displayName: null, onshapeName: null })]));
    const r = await safeAction(() => applyNaming({ systemId, names }));
    if (r.error) {
      setRunning(null);
      toast(r.error, true);
      return null;
    }
    // Renamed by someone else while this was open: theirs stay, and are what a second Apply starts from.
    const others = new Map((r.others ?? []).map((o) => [o.id, o.now]));
    const ours = names.filter((n) => !others.has(n.id));
    const out = await write(ours.flatMap((n) => wantOf(n.id, n.name)));
    keep({ names: ours.flatMap((n) => (was.get(n.id) && was.get(n.id) !== n.name ? [{ id: n.id, from: was.get(n.id)!, to: n.name }] : [])), onshape: onshapeOf(out.written) });
    finish(out, others.size ? `${others.size} renamed by someone else meanwhile were left as they are: ${[...others.values()].slice(0, 3).join(", ")}${others.size > 3 ? ", …" : ""}. Apply again to use yours.` : null);
    return names.map((n) => ({ id: n.id, name: others.get(n.id) ?? n.name }));
  };
  // Names OrbitParts has and Onshape doesn't; those Onshape refused; or those it calls something else, once told to.
  const writeMore = async (wants: Want[]) => {
    const rest = result;
    setResult(null);
    const out = await write(wants);
    const old = last ?? { names: [], onshape: [] };
    const again = new Set(out.written.map((w) => w.id));
    keep({ ...old, onshape: [...old.onshape.filter((o) => !again.has(o.id)), ...onshapeOf(out.written)] });
    const settled = new Set(wants.map((w) => w.id));
    finish({ ...out, other: [...(rest?.other ?? []).filter((w) => !settled.has(w.id)), ...out.other], failed: [...(rest?.failed ?? []).filter((f) => !settled.has(f.want.id)), ...out.failed] });
  };
  const putBack = async () => {
    if (!last) return;
    if (last.onshape.length && !canWrite) return toast("Open the system's assembly in Onshape first: its names there go back too.", true);
    setResult(null);
    setRunning({ text: "Putting back" });
    const r = last.names.length ? await safeAction(() => applyNaming({ systemId, names: last.names.map((n) => ({ id: n.id, name: n.from, from: n.to })) })) : {};
    if (r.error) {
      setRunning(null);
      return toast(r.error, true);
    }
    const others = new Set((r.others ?? []).map((o) => o.id));
    renamed(last.names.filter((n) => !others.has(n.id)).map((n) => ({ id: n.id, name: n.from })));
    const out = await write(last.onshape.filter((o) => !others.has(o.id)).map((o) => ({ id: o.id, key: match.get(o.id)?.key ?? o.key, to: o.was, expected: [o.to] })));
    const stuck = new Set(out.failed.map((f) => f.want.id));
    keep(stuck.size ? { names: [], onshape: last.onshape.filter((o) => stuck.has(o.id)) } : null);
    finish(out, others.size ? `${others.size} were renamed again since, so they stay.` : null);
    toast(stuck.size ? "Put back in OrbitParts; some in Onshape weren't." : "The names before are back.", stuck.size > 0);
  };

  const waiting = parts.filter((p) => waitsForOnshape(p) && !p.removedFromCadAt);
  return { canWrite, running, result, last, reach, apply, writeMore, putBack, wantOf, waiting, dismiss: (id: string) => setResult((r) => r && { ...r, other: r.other.filter((w) => w.id !== id) }) };
}
