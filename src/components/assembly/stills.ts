"use client";

import { useEffect, useRef, useState } from "react";
import type { SceneTools } from "@/components/dashboard/ModelCanvas";
import type { Scene } from "@/lib/assembly/guide";

// Pictures with no still kept yet (storage off, or written without a browser) are drawn here, one
// by one, from the 3D already open. By what they show, for the visit.
const drawn = new Map<string, string>();
const MAX_KEPT = 200;

export type Wanted = { scene: Scene; url: string | null | undefined };

// Each picture's link, in order; null while it isn't there.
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
      if (!url) return;
      if (drawn.size >= MAX_KEPT) drawn.delete(drawn.keys().next().value!);
      drawn.set(keys[i], url);
      again((n) => n + 1);
      timer = setTimeout(next, 120);
    };
    void tools.whenLoaded().then(() => !stop && (timer = setTimeout(next, 900)));
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [tools, sig]);
  return wanted.map((w, i) => w.url ?? drawn.get(ids[i]) ?? null);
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
