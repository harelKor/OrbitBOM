"use client";

import { useEffect, useRef, useState } from "react";
import type { SceneTools } from "@/components/dashboard/ModelCanvas";
import { fillAssemblyStills } from "@/app/(app)/robots/[robotId]/assembly/actions";
import { LOOK, type Scene } from "@/lib/assembly/guide";
import type { AssemblyStep } from "@/lib/data/assembly";

// Pictures with no still kept yet (storage off, or written without a browser) are drawn here, one
// by one, from the 3D already open. By what they show, for the visit.
const drawn = new Map<string, string>();
const MAX_KEPT = 200;

export type Wanted = { scene: Scene; url: string | null | undefined };

// Each picture's link, in order; null while it isn't there, "" when it couldn't be drawn.
export function useStills(tools: SceneTools | null, wanted: Wanted[]): (string | null)[] {
  const [, again] = useState(0);
  const ids = wanted.map((w) => (w.url != null ? "" : JSON.stringify({ ...w.scene, id: 0 })));
  const sig = ids.join("|");
  const list = useRef(wanted);
  useEffect(() => {
    list.current = wanted;
  });
  useEffect(() => {
    if (!tools || !sig.replaceAll("|", "")) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const keys = sig === "" ? [] : list.current.map((w) => (w.url != null ? "" : JSON.stringify({ ...w.scene, id: 0 })));
    const next = () => {
      if (stop) return;
      const i = keys.findIndex((k) => k && !drawn.has(k));
      if (i < 0 || !list.current[i]) return;
      const url = tools.still(structuredClone(list.current[i].scene));
      if (drawn.size >= MAX_KEPT) drawn.delete(drawn.keys().next().value!);
      drawn.set(keys[i], url ?? "");
      again((n) => n + 1);
      timer = setTimeout(next, 30);
    };
    void tools.whenLoaded().then(() => !stop && (timer = setTimeout(next, 100)));
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [tools, sig]);
  return wanted.map((w, i) => w.url ?? drawn.get(ids[i]) ?? null);
}

// A step written without a browser (Claude's) has no stills: once this device has drawn them all, they
// are kept for everyone. `robotId` null: a member who can't write steps. `urls`: useStills's, the
// pictures first and then the right and wrong one.
// `sig`: what the picture shows now (stillSig); a still of something else is as old as one in an older look.
// One kept before `sig` was is drawn again only by who can keep the new one (`fills`), not on every phone.
const old = (x: { look?: number; sig?: string }, sig: string | undefined, fills: boolean) => x.look !== LOOK || (!!sig && x.sig !== sig && (!!x.sig || fills));
export const oldStill = (x: { imageKey: string | null; look?: number; sig?: string }, sig?: string, fills = true) => !x.imageKey || old(x, sig, fills);
export const oldFlip = (f: { okKey: string | null; badKey: string | null; look?: number; sig?: string }, sig?: string, fills = true) => !f.okKey || !f.badKey || old(f, sig, fills);
const kept = new Set<string>();
export function useFillStills(robotId: string | null, step: AssemblyStep, urls: (string | null)[], sigs: readonly (string | undefined)[]) {
  const g = step.guide;
  const next = !!step.redrawn; // the pictures that wait for CAD
  const n = Math.max(1, g?.shots.length ?? 0);
  const need = !!robotId && !!g && (g.shots.some((x, i) => oldStill(x, sigs[i])) || (!!g.flip && oldFlip(g.flip, sigs[n])));
  const id = `${step.id}:${sigs.join()}`; // once a visit for each thing it shows
  const all = need && urls.every(Boolean);
  const list = useRef({ urls, sigs });
  useEffect(() => {
    list.current = { urls, sigs };
  });
  useEffect(() => {
    if (!all || !robotId || !g || kept.has(id)) return;
    kept.add(id);
    void (async () => {
      const at = [...list.current.urls];
      const now = [...list.current.sigs];
      const send = (old: boolean, i: number) => (old && at[i]?.startsWith("data:") ? uploadStill(at[i]) : null);
      const shots: Record<string, string> = {};
      const sigOf: Record<string, string> = {};
      const was: Record<string, string | null> = {};
      for (const [i, x] of g.shots.entries()) {
        const key = await send(oldStill(x, now[i]), i);
        if (!key) continue;
        shots[x.id] = key;
        was[x.id] = x.imageKey;
        if (now[i]) sigOf[x.id] = now[i];
      }
      const ok = g.flip ? await send(oldFlip(g.flip, now[n]), n) : null;
      const bad = g.flip ? await send(oldFlip(g.flip, now[n]), n + 1) : null;
      if (Object.keys(shots).length || ok || bad) await fillAssemblyStills(robotId, step.id, { shots, ok, bad, sigs: sigOf, was, flipSig: now[n], flipWas: g.flip?.okKey ?? null, next });
    })().catch(() => {});
  }, [all, robotId, g, next, step.id, id, n]);
}

// A still, made smaller (about 960 px wide) and uploaded; null when storage isn't set up or it fails.
export async function uploadStill(dataUrl: string): Promise<string | null> {
  try {
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const k = Math.min(1, 960 / img.width);
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/jpeg", 0.82));
    if (!blob) return null;
    const form = new FormData();
    form.append("file", blob, "still.jpg");
    const res = await fetch("/api/assembly-stills", { method: "POST", body: form });
    const r = (await res.json().catch(() => ({}))) as { path?: string };
    return res.ok && r.path ? r.path : null;
  } catch {
    return null;
  }
}
