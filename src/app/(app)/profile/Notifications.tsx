"use client";

import { useEffect, useState, useTransition } from "react";
import { Checkbox } from "@/components/ui/Checkbox";
import { toast } from "@/components/ui/Toaster";
import { currentLang } from "@/components/shell/Hebrew";
import { safeAction } from "@/lib/safeAction";
import type { PushKind } from "@/config/push";
import { sendTestPush, setPushKind } from "./actions";

type Option = { kind: PushKind; label: string; detail: string };
// What this device can do: the browser has no Web Push, an iPhone outside the installed app, the
// service worker isn't running (local dev, the desktop app's pane), permission blocked, or off / on.
type DeviceState = "checking" | "unsupported" | "ios" | "no-worker" | "denied" | "off" | "on";

// Profile → Notifications (plan/web-push.md): turn Web Push on for this device and pick what you
// get. The choices are the member's (every device of theirs); on / off is the device's.
export function Notifications({ options, chosen, ready, devices }: { options: Option[]; chosen: PushKind[]; ready: boolean; devices: number }) {
  const [state, setState] = useState<DeviceState>("checking");
  const [kinds, setKinds] = useState(chosen);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let live = true;
    (async () => {
      const next = await deviceState();
      if (!live) return;
      setState(next.state);
      // Keep the server's copy in step (its language follows Hebrew mode; a dropped row comes back).
      if (next.subscription) void saveOnServer(next.subscription);
    })();
    return () => {
      live = false;
    };
  }, []);

  const turnOn = () =>
    startTransition(async () => {
      const r = await subscribe();
      if (r.error) toast(r.error, true);
      setState((await deviceState()).state);
    });
  const turnOff = () =>
    startTransition(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/subscription", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
        await sub.unsubscribe().catch(() => {});
      }
      setState("off");
    });
  const toggle = (kind: PushKind, on: boolean) => {
    const show = (ticked: boolean) => setKinds((now) => (ticked ? [...now, kind] : now.filter((k) => k !== kind)));
    show(on);
    startTransition(async () => {
      const r = await safeAction(() => setPushKind(kind, on));
      if (r.error) {
        toast(r.error, true);
        show(!on);
      }
    });
  };
  const test = () =>
    startTransition(async () => {
      const r = await safeAction(() => sendTestPush());
      toast(r.error ?? (r.sent === 1 ? "Sent to 1 device." : `Sent to ${r.sent} devices.`), !!r.error);
    });

  return (
    <section className="panel space-y-3 p-5">
      <h2 className="font-semibold">Notifications</h2>
      {!ready ? (
        <p className="text-sm text-fg-2">Notifications aren&apos;t set up on the server yet.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="flex-1 text-fg-2">{STATE_TEXT[state]}</span>
            {state === "off" && (
              <button className="btn-primary" disabled={pending} onClick={turnOn}>
                Turn on for this device
              </button>
            )}
            {state === "on" && (
              <>
                <button className="btn" disabled={pending} onClick={test}>
                  Send a test
                </button>
                <button className="btn" disabled={pending} onClick={turnOff}>
                  Turn off
                </button>
              </>
            )}
          </div>
          {options.length > 0 ? (
            <ul className="space-y-1">
              {options.map((o) => (
                <li key={o.kind} className="flex flex-wrap items-center gap-x-3">
                  <Checkbox checked={kinds.includes(o.kind)} onChange={(on) => toggle(o.kind, on)}>
                    {o.label}
                  </Checkbox>
                  <span className="text-xs text-muted">{o.detail}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Nothing to be told about yet: your team sets what you can get.</p>
          )}
          <p className="text-xs text-muted">
            {devices === 1 ? "1 device of yours has them on." : `${devices} devices of yours have them on.`} On iPhone, add OrbitParts to the Home Screen first and turn them on from there.
          </p>
        </>
      )}
    </section>
  );
}

const STATE_TEXT: Record<DeviceState, string> = {
  checking: "Checking this device…",
  unsupported: "This browser can't show notifications.",
  ios: "On iPhone, notifications work in the installed app: Share → Add to Home Screen, then open it from there.",
  "no-worker": "Notifications work in the installed app or in Chrome on the live site, not here.",
  denied: "Notifications are blocked for OrbitParts in this browser's settings.",
  off: "Off on this device.",
  on: "On for this device.",
};

async function deviceState(): Promise<{ state: DeviceState; subscription?: PushSubscription }> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) && !(navigator as { standalone?: boolean }).standalone;
    return { state: ios ? "ios" : "unsupported" };
  }
  if (Notification.permission === "denied") return { state: "denied" };
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return { state: "no-worker" };
  const subscription = (await reg.pushManager.getSubscription()) ?? undefined;
  return { state: subscription && Notification.permission === "granted" ? "on" : "off", subscription };
}

async function saveOnServer(sub: PushSubscription): Promise<boolean> {
  const res = await fetch("/api/push/subscription", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ subscription: sub.toJSON(), lang: currentLang() }),
  }).catch(() => null);
  return !!res?.ok;
}

async function subscribe(): Promise<{ error?: string }> {
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return { error: "Notifications work in the installed app or in Chrome on the live site, not here." };
  if ((await Notification.requestPermission()) !== "granted") return { error: "Notifications weren't allowed." };
  const res = await fetch("/api/push/key").catch(() => null);
  const key = res?.ok ? ((await res.json()) as { key: string | null }).key : null;
  if (!key) return { error: "Notifications aren't set up on the server yet." };
  try {
    let sub = await reg.pushManager.getSubscription();
    // A subscription made with another key (the server's secret changed) can't be used.
    if (sub && !sameKey(sub, key)) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64Url(key) });
    if (!(await saveOnServer(sub))) return { error: "Not saved. Check the connection and try again." };
    return {};
  } catch {
    return { error: "This browser refused to turn notifications on." };
  }
}

function fromBase64Url(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function sameKey(sub: PushSubscription, key: string): boolean {
  const own = sub.options.applicationServerKey;
  if (!own) return true;
  const a = new Uint8Array(own);
  const b = fromBase64Url(key);
  return a.length === b.length && a.every((v, i) => v === b[i]);
}
