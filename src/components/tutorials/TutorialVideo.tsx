"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";

// A step's clip: silent, looping, playing only while it's on screen (a page of ten clips doesn't
// download ten videos at once). Tap to pause / play. The poster holds its place before it loads,
// sized from the clip's own width and height so the page doesn't jump.
export function TutorialVideo({ id, w, h, phone = false, autoPlay = true, className = "" }: { id: string; w: number; h: number; phone?: boolean; autoPlay?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(!autoPlay);
  const [failed, setFailed] = useState(false);
  const pausedByUser = useRef(!autoPlay);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !pausedByUser.current) void el.play().catch(() => setPaused(true));
        else if (!entry.isIntersecting) el.pause();
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  if (failed) return null;
  const src = `/api/tutorials/video/${id}`;
  return (
    <div
      className={`group relative overflow-hidden rounded-xl border border-line bg-raised shadow-sm ${phone ? "mx-auto max-w-[18rem]" : ""} ${className}`}
      style={{ aspectRatio: `${w} / ${h}` }}
    >
      <video
        ref={ref}
        src={`${src}.mp4`}
        poster={`${src}.jpg`}
        muted
        loop
        playsInline
        preload="none"
        onError={() => setFailed(true)}
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
        onClick={(e) => {
          const v = e.currentTarget;
          pausedByUser.current = !v.paused;
          if (v.paused) void v.play();
          else v.pause();
        }}
        className="h-full w-full cursor-pointer object-contain"
      />
      {paused && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/10">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/55 text-white shadow-lg backdrop-blur-sm">
            <Icon name="play" className="h-7 w-7" />
          </span>
        </span>
      )}
    </div>
  );
}
