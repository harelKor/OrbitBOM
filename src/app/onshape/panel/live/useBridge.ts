"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BRIDGE, type AnswerOf, type FromOnshape, type Picked, type Place, type ToOnshape } from "@/lib/panel/bridge";

// The strip's line to the extension around it: a private channel it hands over once this page says it's listening.
// Only a page of Onshape's may (the server lets nobody else frame us either).
const ONSHAPE = /^https:\/\/[a-z0-9-]+\.onshape\.com$/i;
const WAIT_MS = 60_000; // a big part's faces take a few seconds

export type Bridge = {
  place: Place | null;
  items: Picked[];
  measure: string;
  pin: { id: string } | null; // the pin pressed; a new object each press
  again: number; // goes up when something may have changed in the window
  tell: (m: ToOnshape) => void;
  ask: <W extends keyof AnswerOf>(what: W, partId?: string) => Promise<AnswerOf[W]>;
};

export function useBridge(): Bridge {
  const port = useRef<MessagePort | null>(null);
  const asked = useRef(new Map<number, { ok: (x: unknown) => void; no: (e: Error) => void }>());
  const count = useRef(0);
  const [place, setPlace] = useState<Place | null>(null);
  const [picked, setPicked] = useState<{ items: Picked[]; measure: string }>({ items: [], measure: "" });
  const [pin, setPin] = useState<{ id: string } | null>(null);
  const [again, setAgain] = useState(0);

  const tell = useCallback((m: ToOnshape) => port.current?.postMessage(m), []);

  useEffect(() => {
    const waiting = asked.current;
    const heard = (e: MessageEvent<FromOnshape>) => {
      const m = e.data;
      if (m.type === "place") {
        document.documentElement.dataset.theme = m.dark ? "dark" : "light";
        setPlace(m.place);
      } else if (m.type === "selection") setPicked({ items: m.items, measure: m.measure });
      else if (m.type === "pin") setPin({ id: m.id });
      else if (m.type === "again") setAgain((n) => n + 1);
      else if (m.type === "answer") {
        const w = waiting.get(m.n);
        waiting.delete(m.n);
        if (m.error) w?.no(new Error(m.error));
        else w?.ok(m.data);
      }
    };
    const hello = (e: MessageEvent) => {
      if (e.source !== window.parent || !ONSHAPE.test(e.origin) || e.data?.orbitparts !== "hello" || !e.ports[0]) return;
      port.current?.close();
      port.current = e.ports[0];
      port.current.onmessage = heard;
      tell({ type: "ready", bridge: BRIDGE });
    };
    window.addEventListener("message", hello);
    // Only says this page is listening: whoever frames us answers with a channel, and is checked above.
    window.parent.postMessage({ orbitparts: "here" }, "*");
    return () => {
      window.removeEventListener("message", hello);
      port.current?.close();
      port.current = null;
    };
  }, [tell]);

  const ask = useCallback(
    <W extends keyof AnswerOf>(what: W, partId?: string) =>
      new Promise<AnswerOf[W]>((ok, no) => {
        const n = ++count.current;
        const late = setTimeout(() => {
          asked.current.delete(n);
          no(new Error("Onshape didn't answer. Try again."));
        }, WAIT_MS);
        const done = <A,>(fn: (a: A) => void) => (a: A) => {
          clearTimeout(late);
          fn(a);
        };
        asked.current.set(n, { ok: done(ok as (x: unknown) => void), no: done(no) });
        tell(what === "body" ? { type: "ask", n, what: "body", partId: partId! } : { type: "ask", n, what: "parts" });
      }),
    [tell],
  );

  return { place, ...picked, pin, again, tell, ask };
}
