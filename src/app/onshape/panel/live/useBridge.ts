"use client";

import { usePathname } from "next/navigation";
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { BRIDGE, type AnswerOf, type AskOf, type FromOnshape, type Picked, type Place, type PopOf, type ToOnshape } from "@/lib/panel/bridge";

// A page's line to the extension around it (the strip's, and since bridge 2 the window's pages'): a private channel it
// hands over once this page says it's listening. Outside the extension (Onshape's own panel) `bridge` stays 0.
// Only a page of Onshape's may (the server lets nobody else frame us either).
const ONSHAPE = /^https:\/\/[a-z0-9-]+\.onshape\.com$/i;
const WAIT_MS = 90_000; // a big part's faces take a few seconds, moving a system's Derives longer
const NO_LIMIT = new Set<keyof AnswerOf>(["region"]); // the member drags it in their own time

export type Ask = <W extends keyof AnswerOf>(what: W, ...more: AskOf[W] extends undefined ? [] : [AskOf[W]]) => Promise<AnswerOf[W]>;
export type Bridge = {
  bridge: number; // 0: not in the extension (or not yet), 1 or 2: a member's old copy
  place: Place | null;
  items: Picked[];
  measure: string;
  pin: { id: string } | null; // the pin pressed; a new object each press
  again: number; // goes up when something may have changed in the window
  tell: (m: ToOnshape) => void;
  shown: number; // goes up when what this page drew has to be sent again
  pop: PopOf | null; // the comment this page shows beside its pin
  popped: number; // goes up when that one was closed
  tap: number; // goes up when the model is pressed while it's open
  key: { key: string } | null; // a key asked for with `keys`; a new object each press
  ask: Ask;
};

// One line for each page, held by the panel's layout (Harel, 2027-01-02: every page follows Onshape's dark theme, also one
// that asks nothing of the extension). A new page gets a new line, and what the last one drew goes with the old.
const Line = createContext<Bridge | null>(null);
export function useBridge(): Bridge {
  const b = useContext(Line);
  if (!b) throw new Error("useBridge is for the panel's pages.");
  return b;
}
export const PanelBridge = ({ children }: { children: React.ReactNode }) => createElement(Held, { key: usePathname() }, children);
const Held = ({ children }: { children?: React.ReactNode }) => createElement(Line.Provider, { value: useLine() }, children);

function useLine(): Bridge {
  const port = useRef<MessagePort | null>(null);
  const asked = useRef(new Map<number, { ok: (x: unknown) => void; no: (e: Error) => void }>());
  const count = useRef(0);
  const [place, setPlace] = useState<Place | null>(null);
  const [picked, setPicked] = useState<{ items: Picked[]; measure: string }>({ items: [], measure: "" });
  const [pin, setPin] = useState<{ id: string } | null>(null);
  const [again, setAgain] = useState(0);
  const [shown, setShown] = useState(0);
  const [key, setKey] = useState<{ key: string } | null>(null);
  const [pop, setPop] = useState<PopOf | null>(null);
  const [popped, setPopped] = useState(0);
  const [tap, setTap] = useState(0);
  const [bridge, setBridge] = useState(0);

  const tell = useCallback((m: ToOnshape) => {
    // A drawing's numbers are handed over, not copied: a system is several MB.
    const move = m.type === "draw" ? [...new Set(m.shapes.flatMap((s) => [s.positions.buffer, s.index.buffer, ...(s.edges ? [s.edges.buffer] : [])]))] : [];
    port.current?.postMessage(m, move as Transferable[]);
  }, []);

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
      else if (m.type === "shown") setShown((n) => n + 1);
      else if (m.type === "key") setKey({ key: m.key });
      else if (m.type === "pop") setPop(m.data);
      else if (m.type === "popped") setPopped((n) => n + 1);
      else if (m.type === "tap") setTap((n) => n + 1);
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
      setBridge(Number(e.data.bridge) || 1);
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
    (what: keyof AnswerOf, more?: object) =>
      new Promise<unknown>((ok, no) => {
        if (!port.current) return no(new Error("This works in the OrbitParts extension."));
        const n = ++count.current;
        const late = NO_LIMIT.has(what)
          ? undefined
          : setTimeout(() => {
              asked.current.delete(n);
              no(new Error("Onshape didn't answer. Try again."));
            }, WAIT_MS);
        const done = <A,>(fn: (a: A) => void) => (a: A) => {
          clearTimeout(late);
          fn(a);
        };
        asked.current.set(n, { ok: done(ok), no: done(no) });
        tell({ type: "ask", ...more, n, what });
      }),
    [tell],
  ) as Ask;

  return useMemo(() => ({ bridge, place, ...picked, pin, again, shown, key, pop, popped, tap, tell, ask }), [bridge, place, picked, pin, again, shown, key, pop, popped, tap, tell, ask]);
}
