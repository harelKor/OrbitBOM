"use client";

import { useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";

// The OrbitParts film at the top of Tutorials (Harel, 2026-12-29). Unlike a step's clip it has sound, so
// it plays only when pressed, with the browser's own controls; nothing of it is downloaded before that
// but its picture. The files are `promo/<n>` beside the clips (lib/tutorials PROMO).
export function PromoVideo({ id }: { id: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  const src = `/api/tutorials/video/${id}`;
  return (
    <div className="relative aspect-video max-w-3xl overflow-hidden rounded-2xl border border-line bg-black shadow-sm">
      <video
        ref={ref}
        src={`${src}.mp4`}
        poster={`${src}.jpg`}
        controls={started}
        playsInline
        preload="none"
        onPlay={() => setStarted(true)}
        onError={() => setFailed(true)}
        className="h-full w-full"
      />
      {!started && (
        <button type="button" onClick={() => void ref.current?.play().catch(() => setStarted(true))} aria-label="Play the OrbitParts film" className="group absolute inset-0 flex items-center justify-center bg-black/20 transition-colors hover:bg-black/10">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-accent text-white shadow-xl transition-transform group-hover:scale-105 group-active:scale-[0.98]">
            <Icon name="play" className="h-9 w-9" />
          </span>
        </button>
      )}
    </div>
  );
}
