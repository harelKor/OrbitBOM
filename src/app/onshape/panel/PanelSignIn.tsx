"use client";

import { useEffect, useRef, useState } from "react";

const CONNECT = "/onshape/connect";
const openConnect = () => window.open(CONNECT, "orbitbom-signin", "width=480,height=640") ?? window.open(CONNECT, "_blank");

// Google won't load inside Onshape's iframe, so sign-in happens in a window of its own (device
// code, plan/panel-signin.md): the panel shows a short code, the member types it there while signed
// in with Google, and the panel polls with its own secret token until the code turns into its cookie.
export function PanelSignIn() {
  const [state, setState] = useState<"idle" | "waiting" | "expired">("idle");
  const [code, setCode] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const poll = useRef<ReturnType<typeof setInterval>>(undefined);
  useEffect(() => () => clearInterval(poll.current), []);

  async function signIn() {
    clearInterval(poll.current);
    const popup = window.open("about:blank", "orbitbom-signin", "width=480,height=640");
    const res = await fetch("/api/panel/login", { method: "POST" }).catch(() => null);
    const { token, userCode, expiresInMs, error } = ((await res?.json().catch(() => null)) ?? {}) as { token?: string; userCode?: string; expiresInMs?: number; error?: string };
    if (!token || !userCode) {
      popup?.close();
      setRefused(error ?? "Sign-in isn't answering. Try again in a minute.");
      return setState("expired");
    }
    setRefused(null);
    setCode(`${userCode.slice(0, 4)}-${userCode.slice(4)}`);
    if (popup) popup.location.href = CONNECT;
    else openConnect();
    setState("waiting");
    const until = Date.now() + (expiresInMs ?? 600_000);
    poll.current = setInterval(async () => {
      const r = await fetch(`/api/panel/login?token=${encodeURIComponent(token)}`, { cache: "no-store" }).catch(() => null);
      const { state: now } = ((await r?.json().catch(() => null)) ?? {}) as { state?: string };
      if (now === "waiting" || (!now && Date.now() < until)) return;
      clearInterval(poll.current);
      if (now === "signed-in") window.location.reload();
      else setState("expired");
    }, 2000);
  }

  return (
    <div className="space-y-3">
      <h1 className="text-base font-semibold">OrbitParts</h1>
      {state === "waiting" && code ? (
        <>
          <p className="text-muted">In the window that opened, sign in with your team Google account if it asks, then type this code:</p>
          <p translate="no" className="rounded-lg border border-line bg-surface py-3 text-center font-mono text-3xl font-bold tracking-[0.2em] tabular-nums select-all">
            {code}
          </p>
          <p className="text-xs text-muted">Waiting for the code… It works for 10 minutes.</p>
          <div className="flex gap-2">
            <button className="btn min-h-10 flex-1 active:scale-[0.98]" onClick={openConnect}>
              Open the window again
            </button>
            <button className="btn min-h-10 flex-1 active:scale-[0.98]" onClick={signIn}>
              New code
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="text-muted">Sign in with your team Google account to see this assembly&apos;s BOM.</p>
          <button className="btn-primary min-h-11 w-full active:scale-[0.98]" onClick={signIn}>
            Sign in
          </button>
          {state === "expired" && <p className="text-rose-700 dark:text-rose-300">{refused ?? "The code ran out. Press Sign in for a new one."}</p>}
        </>
      )}
    </div>
  );
}
