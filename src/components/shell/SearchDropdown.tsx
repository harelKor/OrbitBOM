"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { useInventoryPopup } from "@/components/inventory/InventoryPopup";
import { usePlayingRobots } from "@/components/issues/PlayingRobots";
import { Icon } from "@/components/ui/Icon";
import { peekProps, usePeek } from "@/components/ui/longPress";
import { StatusPill } from "@/components/ui/StatusPill";
import { formatStock } from "@/lib/inventory/stock";
import type { SearchResults } from "@/lib/data/search";
import type { HelpResult } from "@/lib/tutorials/help";
import { loadHebrewTutorials } from "@/lib/tutorials/hebrew";
import { useLang } from "./Hebrew";
import { type Recent, readLately } from "./lately";
import { useMode } from "./ModeContext";
import { ROBOT_COOKIE } from "./mode";

type Hit = { kind: "part" | "item"; id: string } | { kind: "page" | "tutorial" | "system"; id: string; href: string };
const hrefOf = (s: { robotId: string; id: string }) => `/robots/${s.robotId}/systems/${s.id}`;

// The robot the left panel points at (useRobotContext keeps the cookie on it), for page links.
const robotNow = () => document.cookie.match(new RegExp(`(?:^|; )${ROBOT_COOKIE}=([0-9a-f-]{36})`))?.[1] ?? null;

// The top bar search's results (Harel, 2026-11-04): BOM parts by system, then inventory items by
// category, from every active robot and the whole shelf. Picking one opens its window over the
// page you're on. ↑ ↓ move, Enter opens, Escape closes. On a phone it's a short box, the full width
// under the search, holding every result: a finger scrolls it without moving the page, and holding
// a result shows its whole name and picture until the finger lifts (Harel, 2026-11-12).
// Under them, Pages & features and Tutorials (Harel, 2026-12-01; under since 2026-12-25): "order list" offers the page,
// "syncing system in onshape" the tutorial at the matching step. They're matched in the browser
// (src/lib/tutorials/help.ts, loaded on the first search), so they show before the parts arrive.
// Enter waits for the parts: it would open a tutorial while they load. Systems come first, and with
// nothing typed the box offers what this device opened lately.
export function SearchDropdown({ q, open, onClose, input }: { q: string; open: boolean; onClose: () => void; input: React.RefObject<HTMLInputElement | null> }) {
  const { openItem } = useInventoryPopup();
  const [loaded, setResults] = useState<SearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0); // "Try again" asks the same text once more
  const [active, setActive] = useState(0);
  const [answered, setAnswered] = useState(""); // the last text the server answered, or failed on
  const panel = useRef<HTMLDivElement>(null);
  const query = q.trim();
  const results = query ? loaded : null; // a cleared box forgets the last answer
  const peek = usePeek();
  const router = useRouter();
  const { mode } = useMode();
  const playing = usePlayingRobots();
  const lang = useLang();
  const [help, setHelp] = useState<{ q: string; pages: HelpResult[]; tutorials: HelpResult[] } | null>(null);

  // A short pause after typing, and the last search dropped once the text changes.
  useEffect(() => {
    if (query.length < 2) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      let ok = true;
      setLoading(true);
      setFailed(false);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, { signal: ctrl.signal });
        if (res.ok) {
          setResults(await res.json());
          setActive(0);
        } else ok = false;
      } catch {
        ok = false;
      }
      if (!ctrl.signal.aborted) {
        // The last text's results would pass for this one's.
        if (!ok) setResults(null);
        setFailed(!ok);
        setLoading(false);
        setAnswered(query);
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, tries]);
  useEffect(() => {
    if (query.length < 2) return;
    let live = true;
    // In Hebrew mode the tutorials' Hebrew copies are searched and shown too.
    void Promise.all([import("@/lib/tutorials/help"), lang === "he" ? loadHebrewTutorials() : undefined]).then(([m, he]) => {
      const robot = robotNow();
      if (live) setHelp({ q: query, ...m.helpResults(query, mode, robot, he, !!robot && playing.has(robot)) });
    });
    return () => {
      live = false;
    };
  }, [query, mode, lang, playing]);
  const helpNow = help && help.q === query ? help : null;

  // With nothing typed: what this device opened last.
  const [recent, setRecent] = useState<Recent[]>([]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read from the device as the box opens
    if (open && !query) setRecent(readLately());
  }, [open, query]);
  const lately = query ? [] : recent;

  const hits: Hit[] = [
    ...lately.map((r): Hit => (r.kind === "system" ? { kind: "system", id: r.id, href: hrefOf(r) } : { kind: r.kind, id: r.id })),
    ...(results
      ? [...results.systems.map((s) => ({ kind: "system" as const, id: s.id, href: hrefOf(s) })), ...results.bom.flatMap((s) => s.parts.map((p) => ({ kind: "part" as const, id: p.id }))), ...results.inventory.flatMap((s) => s.items.map((i) => ({ kind: "item" as const, id: i.id })))]
      : []),
    ...(helpNow?.pages ?? []).map((r) => ({ kind: "page" as const, id: r.key, href: r.href })),
    ...(helpNow?.tutorials ?? []).map((r) => ({ kind: "tutorial" as const, id: r.key, href: r.href })),
  ];
  const pick = (h: Hit) => {
    onClose();
    input.current?.blur();
    if ("href" in h) router.push(h.href);
    else if (h.kind === "part") void openPartWindow(h.id);
    else openItem(h.id);
  };

  // Keys arrive at the search box; the list follows them.
  useEffect(() => {
    const el = input.current;
    if (!el || !open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      if (!hits.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setActive((a) => (a + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length);
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (query && active === 0 && answered !== query) return;
        pick(hits[Math.min(active, hits.length - 1)]);
      }
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  });
  useEffect(() => {
    panel.current?.querySelector("[data-active=true]")?.scrollIntoView({ block: "nearest" });
  }, [active]);
  // A press anywhere else closes it.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !input.current?.contains(t)) onClose();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, onClose, input]);

  if (!open || (query ? query.length < 2 : !lately.length)) return null;
  const helpCount = (helpNow?.pages.length ?? 0) + (helpNow?.tutorials.length ?? 0);
  const found = !!results && results.systems.length + results.bom.length + results.inventory.length > 0;
  const empty = results && !failed && !results.systems.length && !results.bom.length && !results.inventory.length && !helpCount;
  // A row's place in the arrow keys' order is its place in `hits`.
  const row = (h: Hit, peekOf: ReturnType<typeof peekProps> | null, content: React.ReactNode) => {
    const i = hits.findIndex((x) => x.kind === h.kind && x.id === h.id);
    return (
      <button
        key={`${h.kind}:${h.id}`}
        type="button"
        data-active={i === active}
        onMouseEnter={() => setActive(i)}
        onClick={() => pick(h)}
        {...(peekOf ?? {})}
        className="flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left data-[active=true]:bg-accent/15"
      >
        {content}
      </button>
    );
  };
  const thumb = (url: string | null) => (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md bg-white">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
        <img src={url} alt="" className="h-full w-full object-contain p-0.5" />
      ) : (
        <Icon name="box" className="h-4 w-4 text-slate-400" />
      )}
    </span>
  );
  const tile = (icon: "cube" | "box" | "layers") => (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent/12 text-accent dark:text-[#8aa0ff]">
      <Icon name={icon} className="h-4.5 w-4.5" />
    </span>
  );
  const systemRow = (s: { id: string; name: string; robotId: string; robotName: string | null }) =>
    row(
      { kind: "system", id: s.id, href: hrefOf(s) },
      null,
      <>
        {tile("layers")}
        <span translate="no" className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{s.name}</span>
          {s.robotName && <span className="block truncate text-xs text-subtle">{s.robotName}</span>}
        </span>
        <Icon name="arrow" className="h-4 w-4 shrink-0 text-subtle" />
      </>,
    );
  const helpRow = (kind: "page" | "tutorial", r: HelpResult) =>
    row(
      { kind, id: r.key, href: r.href },
      null,
      <>
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${kind === "page" ? "bg-accent text-white" : "bg-accent/12 text-accent dark:text-[#8aa0ff]"}`}>
          <Icon name={r.icon} className="h-4.5 w-4.5" />
        </span>
        {/* A tutorial's title and step are already in the member's language (its Hebrew copy). */}
        <span className="min-w-0 flex-1" translate={kind === "tutorial" ? "no" : undefined}>
          <span className="block truncate text-sm font-semibold">{r.title}</span>
          <span className="block truncate text-xs text-subtle">{r.sub}</span>
        </span>
        <Icon name={kind === "page" ? "arrow" : "book"} className="h-4 w-4 shrink-0 text-subtle" />
      </>,
    );
  const heading = (icon: "cube" | "box", text: React.ReactNode, more: number) => (
    <div className="flex items-center gap-1.5 px-2 pt-2 pb-1 text-[0.6875rem] font-semibold tracking-wide text-subtle uppercase">
      <Icon name={icon} className="h-3.5 w-3.5" />
      <span className="min-w-0 truncate">{text}</span>
      {more > 0 && <span className="ml-auto shrink-0 font-normal normal-case tabular-nums">+{more} more</span>}
    </div>
  );

  return (
    <div
      ref={panel}
      role="listbox"
      {...peek.hold}
      className="hold-area absolute top-full left-0 z-50 mt-1.5 max-h-[min(70vh,40rem)] w-[min(40rem,calc(100vw-2rem))] overflow-y-auto overscroll-contain rounded-xl border border-line-strong bg-surface p-1.5 text-fg shadow-2xl [-webkit-overflow-scrolling:touch] max-md:right-0 max-md:max-h-[min(45vh,20rem)] max-md:w-auto"
    >
      {results?.meant && (
        <p className="px-2 pt-1 pb-1 text-xs text-subtle">
          Nothing is spelled that way. Showing <b translate="no" className="text-fg-2">{results.meant}</b>
        </p>
      )}
      {results?.near && <p className="px-2 pt-1 pb-1 text-xs text-subtle">Nothing has all of these words. The closest:</p>}
      {!results && loading && <p className="px-2 py-3 text-sm text-subtle">Searching…</p>}
      {empty && <p className="px-2 py-3 text-sm text-subtle">Nothing on the BOM, the shelf or in the tutorials matches “{query}”.</p>}
      {failed && query && !loading && (
        <div className="flex flex-wrap items-center gap-2 px-2 py-2 text-sm text-bad">
          <span className="min-w-0 flex-1">Couldn&apos;t search. Check the connection.</span>
          <button type="button" onClick={() => setTries((n) => n + 1)} className="btn active:scale-[0.98] pointer-coarse:min-h-9">Try again</button>
        </div>
      )}
      {lately.length > 0 && <div className="px-2 pt-1 pb-0.5 text-xs font-bold text-muted">Lately</div>}
      {lately.map((r) =>
        r.kind === "system"
          ? systemRow({ ...r, robotName: null })
          : row(
              { kind: r.kind, id: r.id },
              null,
              <>
                {tile(r.kind === "part" ? "cube" : "box")}
                <span translate="no" dir="auto" className="min-w-0 flex-1 truncate text-sm font-semibold">{r.name}</span>
              </>,
            ),
      )}
      {!!results?.systems.length && <div className="px-2 pt-1 pb-0.5 text-xs font-bold text-muted">Systems</div>}
      {results?.systems.map(systemRow)}
      {results && results.bom.length > 0 && (
        <div className={`px-2 pt-1 text-xs font-bold text-muted ${results.systems.length ? "mt-1 border-t border-line pt-2" : ""}`}>BOM</div>
      )}
      {results?.bom.map((s) => (
        <section key={s.systemId}>
          {heading("cube", `${s.systemName} · ${s.robotName}`, s.more)}
          {s.parts.map((p) =>
            row(
              { kind: "part", id: p.id },
              peekProps(p.name, p.thumbUrl, [p.partNumber, s.systemName].filter(Boolean).join(" · ")),
              <>
                {thumb(p.thumbUrl)}
                <span className="min-w-0 flex-1">
                  <span translate="no" dir="auto" className="block truncate text-sm font-semibold">{p.name}</span>
                  {p.partNumber && <span className="block truncate text-xs text-subtle tabular-nums">{p.partNumber}</span>}
                </span>
                <StatusPill status={p.status} size="sm" />
              </>,
            ),
          )}
        </section>
      ))}
      {results && results.inventory.length > 0 && (
        <div className={`px-2 pt-1 text-xs font-bold text-muted ${results.bom.length || results.systems.length ? "mt-1 border-t border-line pt-2" : ""}`}>Inventory</div>
      )}
      {results?.inventory.map((s) => (
        <section key={s.category}>
          {heading("box", s.label, s.more)}
          {s.items.map((it) =>
            row(
              { kind: "item", id: it.id },
              peekProps(it.name, it.thumbUrl, `${s.label} · ${formatStock(it.inStock)} on the shelf`),
              <>
                {thumb(it.thumbUrl)}
                <span translate="no" className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{it.name}</span>
                  {it.place && <span className="block truncate text-xs text-subtle">{it.place}</span>}
                </span>
                <span className="shrink-0 text-xs text-muted tabular-nums">{formatStock(it.inStock)} on the shelf</span>
              </>,
            ),
          )}
        </section>
      ))}
      {peek.card}
      {!!helpNow?.pages.length && (
        <>
          <div className={`px-2 pt-1 pb-0.5 text-xs font-bold text-muted ${found ? "mt-1 border-t border-line pt-2" : ""}`}>Pages &amp; features</div>
          {helpNow.pages.map((r) => helpRow("page", r))}
        </>
      )}
      {!!helpNow?.tutorials.length && (
        <>
          <div className={`px-2 pt-1 pb-0.5 text-xs font-bold text-muted ${found || helpNow.pages.length ? "mt-1 border-t border-line pt-2" : ""}`}>Tutorials</div>
          {helpNow.tutorials.map((r) => helpRow("tutorial", r))}
        </>
      )}
    </div>
  );
}
