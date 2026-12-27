"use client";

import { CALL_COSTS, costHint } from "@/config/callCosts";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { useCan } from "@/components/shell/ModeContext";
import { useHelpTopic } from "@/components/tutorials/helpTopic";
import { toast } from "@/components/ui/Toaster";
import { spotsOf } from "@/lib/inventory/places";
import type { Offer } from "@/lib/inventory/productGroups";
import type { Recognized } from "@/lib/recognize/answer";
import { shelfMatches } from "@/lib/recognize/shelf";
import type { QuickLook } from "@/lib/recognize/quick";
import { judge, sureness, type Look, type Shelf, type Verdict } from "@/lib/recognize/looks";
import { combineCounts, type TeethResult } from "@/lib/recognize/teeth";
import { read } from "@/lib/reads";
import { codeIn, stickerPath } from "@/lib/stickers/code";
import { bestOffer, searchStores } from "./AddBox";
import { useInventoryPopup } from "./InventoryPopup";
import type { Draft } from "./ItemForm";
import { uploadPhoto } from "./photo";
import { openCamera } from "./scan/camera";
import { readCodes } from "./scan/codes";
import { eyeState, onEye, openEye, restEye, type EyeState } from "./scan/eye";
import { grayOf, jpegOf, ringBox, ringCrop, shrink } from "./scan/frame";
import { startHud, type Hud } from "./scan/hud";
import { ScanFound, type ScanPick } from "./scan/ScanFound";
import { mergeOffers, ScanResults, type LiveSpec, type Pending } from "./scan/ScanResults";
import { learn, openShelf } from "./scan/shelfLooks";
import { startSight, type Sight } from "./scan/sight";
import { STEADY_SIZE, steadyWatch } from "./scan/steady";
import { startTeethWorker } from "./scan/teethWorker";
import type { InvCategory, Item, Location } from "./types";

// Scan anything (plan/item-recognition.md). A barcode or SKU still goes into the add box as it is
// read. A gear, pulley or sprocket gets a live green lock with its tooth count above it and a button to
// use it (Harel, 2026-11-13). Capture shows results as they arrive:
// the AI's specs (a card that opens the add window filled in), the items already on the shelf,
// and search results from the stores and the whole web (each opens the add window with that
// product).
// Since 2026-12-27 (Harel: "you just hold the camera… the moment it identifies it opens a window with
// the items") it also looks by itself: a QR code of ours, a gear the counter locks on, or whatever is
// held still (scan/steady.ts → the AI picks from our own items, lib/recognize/quick.ts) opens
// ScanFound, each item with Take. Capture stays for what the shelf doesn't have.
// Since the evening of 2026-12-27 the part is recognised on the device itself, several times a second
// (scan/sight.ts, scan/eye.ts, lib/recognize/looks.ts), wherever it's held: no aim ring (Harel: "remove the
// circle… so it recognizes parts instantly"). A clear winner opens at once; lookalikes open as a list the AI
// then sorts; the AI is asked by itself only about what the shelf's pictures don't know. What's taken from a scan teaches
// it. The scanner's light is scan/hud.ts.
// On laptops too, with their own camera (Harel, 2026-12-27): it faces you, so its picture is mirrored.

const LIVE_SIZE = 288; // the part's square for the live count
const STILL_SIZE = 720; // the captured part's square: fine teeth need the pixels
const FRAMES = 8; // live frames voted on
const LIVE_MIN_MS = 90; // live counts run back to back, but not faster than this
const SEND_SIZE = 704;
const PHOTO_SIZE = 1200;
const LOOK_EVERY_MS = 180; // how often the picture is checked for being still
const LOOK_GAP_MS = 2500; // between two looks by itself
const MAX_LOOKS = 5; // by itself, until Scan again: a camera left open doesn't spend the day's answers
const LOCK_HOLD_MS = 700; // a lock this old is real
const SURE_LOOKS = 3; // looks in a row that it's surely that item, before it opens
const UNSURE_MS = 1100; // the same best guess for this long, and lookalikes beside it: show them all
const LONG_MS = 2600; // guesses that keep changing: show them anyway
const COUNT_MS = 1500; // how long a toothed part waits for its count to settle
const LOCK_ON_MS = 330; // the lock closing on the part, before the window
const SAME_CODE_MS = 3000; // after Scan again, the code still in view waits this long

export function ScanButton({
  onCode,
  onNew,
  items,
  categories,
  locations,
  pick,
}: {
  onCode: (code: string) => void;
  onNew?: (over: Partial<Draft>) => void;
  items: Item[];
  categories: InvCategory[];
  locations: Location[];
  pick?: ScanPick; // lending: a found item's button adds it to the picks
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const canAdd = useCan("work") && !!onNew;
  return (
    <>
      <button
        type="button"
        // mousedown keeps the add box focused, so the button doesn't hide under the tap
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen(true)}
        className="btn min-h-12 shrink-0 self-start active:scale-[0.98]"
        title="Scan a part, a barcode or a SKU with the camera"
      >
        <span aria-hidden>▥</span> Scan
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Scan">
        {open && (
          <Scanner
            canAdd={canAdd}
            items={items}
            categories={categories}
            locations={locations}
            pick={pick}
            onCode={(code) => {
              setOpen(false);
              onCode(code);
            }}
            // A made part's sticker: its own page says whether it's the right version.
            onPart={(code) => {
              setOpen(false);
              router.push(stickerPath(code));
            }}
            onNew={(over) => {
              setOpen(false);
              onNew?.(over);
            }}
            onClose={() => setOpen(false)}
          />
        )}
      </Dialog>
    </>
  );
}

type Results = { photo: string | null; live: LiveSpec | null; spec: Pending<Recognized>; stores: Offer[]; web: Pending<Offer[]>; shelf: Item[] };
// `ids`: the items, read from the page's list so a Take shows at once.
type Found = { title: string; note?: string; photo: string | null; ids: string[]; looking?: boolean; live?: LiveSpec | null; photoTaken: boolean };

function Scanner({
  canAdd,
  items,
  categories,
  locations,
  pick,
  onCode,
  onPart,
  onNew,
  onClose,
}: {
  canAdd: boolean;
  items: Item[];
  categories: InvCategory[];
  locations: Location[];
  pick?: ScanPick;
  onCode: (code: string) => void;
  onPart: (code: string) => void;
  onNew: (over: Partial<Draft>) => void;
  onClose: () => void;
}) {
  const { openItem } = useInventoryPopup();
  useHelpTopic("scan");
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const chip = useRef<HTMLDivElement>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const glass = useRef<HTMLCanvasElement>(null);
  const sight = useRef<Sight | null>(null);
  const hud = useRef<Hud | null>(null);
  const shelf = useRef<Shelf | null>(null);
  const [eye, setEye] = useState<EyeState>(eyeState);
  // What it's leaning to, live under the part. `judged`: for how long, and how often it was sure.
  const [guess, setGuess] = useState<{ ids: string[]; sure: number } | null>(null);
  const judged = useRef({ key: "", since: 0, any: 0, sure: 0, looks: 0, best: [] as string[] });
  const judgeNow = useRef<(frames: Float32Array[], now: number) => void>(() => {});
  const taught = useRef<{ looks: Look[] | null; ids: Set<string> }>({ looks: null, ids: new Set() });
  const stillBox = useRef<{ sx: number; sy: number; side: number } | null>(null); // the frozen part's square, shares of the width
  const [results, setResults] = useState<Results | null>(null);
  const [saving, setSaving] = useState(false);
  // A camera that faces you is shown mirrored, so a part moves the way your hand does. Only the
  // picture on screen: what is read and photographed stays as it is.
  const [mirror, setMirror] = useState(false);
  const mirrored = useRef(false);
  // The live lock's settled reading, shown in the chip above the gear.
  const [locked, setLocked] = useState<LiveSpec | null>(null);
  const lockedRef = useRef<LiveSpec | null>(null);
  const photo = useRef<HTMLCanvasElement | null>(null);
  const upload = useRef<Promise<{ key: string; preview: string } | null> | null>(null);
  const frames = useRef<(TeethResult | null)[]>([]);
  const counter = useRef<ReturnType<typeof startTeethWorker> | null>(null);
  const run = useRef(0); // the current capture; answers from an older one are dropped
  const canLook = useCan("work"); // the AI's free answers are for the teams (the route checks too)
  const [found, setFound] = useState<Found | null>(null);
  const [looking, setLooking] = useState<"no" | "yes" | "unsure" | "off">("no");
  const [watch] = useState(steadyWatch);
  const looks = useRef({ busy: false, n: 0, at: 0, lockedAt: 0, teeth: 0 });
  const lastCode = useRef({ code: "", at: 0, busy: false });
  const done = useRef<(code: string) => void>(() => {});
  const look = useRef<(now: number) => void>(() => {});

  // The camera, a barcode reader on it (scan/codes.ts),
  // the part followed and looked at (sight.ts), its teeth counted back to back in a worker, and the light
  // over it drawn every frame.
  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let lookTimer = 0;
    let frame = 0;
    const work = document.createElement("canvas");
    counter.current = startTeethWorker();

    openEye();
    const offEye = onEye(setEye);
    const paint = (time: number) => {
      if (cancelled) return;
      const v = video.current;
      if (v?.videoWidth && hud.current && sight.current && v.clientWidth) {
        const h = hud.current;
        if (lockedRef.current && !v.paused) h.lock();
        else if (!v.paused) h.look();
        h.draw(v, sight.current.view, time);
        if (chip.current) {
          const at = h.top();
          const x = Math.min(0.72, Math.max(0.28, mirrored.current ? 1 - at.x : at.x)) * v.clientWidth;
          chip.current.style.transform = `translate(${x}px, ${Math.max(52, at.y * v.clientHeight - 16)}px) translate(-50%, -100%)`;
          chip.current.style.opacity = lockedRef.current ? "1" : "0";
        }
      }
      frame = requestAnimationFrame(paint);
    };

    const count = async () => {
      while (!cancelled) {
        const started = performance.now();
        const v = video.current;
        if (v && !v.paused && v.videoWidth) {
          const crop = ringCrop(v, LIVE_SIZE, work, partSquare(v, sight.current));
          const r = crop ? await counter.current!.count(crop.rgba, crop.size) : null;
          if (cancelled) return;
          frames.current = [...frames.current, r].slice(-FRAMES);
          // A count shows as soon as 3 recent frames agree on it, and goes when they stop.
          const settled = combineCounts(frames.current, 3);
          const bores = frames.current.map((f) => f?.bore).filter(Boolean);
          const bore: LiveSpec["bore"] = bores.length >= 3 ? (bores.filter((b) => b === "hex").length > bores.length / 2 ? "hex" : "round") : null;
          const next: LiveSpec | null = settled.teeth ? { teeth: settled.teeth, bore } : null;
          if (next?.teeth !== lockedRef.current?.teeth || next?.bore !== lockedRef.current?.bore) {
            lockedRef.current = next;
            setLocked(next);
          }
        }
        const wait = LIVE_MIN_MS - (performance.now() - started);
        await new Promise((r) => setTimeout(r, Math.max(16, wait)));
      }
    };

    (async () => {
      try {
        stream = await openCamera();
        const v = video.current;
        if (cancelled || !v) return stream.getTracks().forEach((t) => t.stop());
        v.srcObject = stream;
        mirrored.current = matchMedia("(pointer: fine)").matches && stream.getVideoTracks()[0]?.getSettings().facingMode !== "environment";
        setMirror(mirrored.current);
        await v.play();
      } catch {
        setCamError("Couldn't open the camera. Allow camera access for this site, or type the name.");
        return;
      }
      const v = video.current;
      if (cancelled || !v || !glass.current || !overlay.current) return;
      sight.current = startSight(v, () => shelf.current, (frames) => judgeNow.current(frames, performance.now()));
      hud.current = startHud(glass.current, overlay.current);
      frame = requestAnimationFrame(paint);
      void count();
      lookTimer = window.setInterval(() => look.current(performance.now()), LOOK_EVERY_MS);
      void readCodes(v, (code) => done.current(code), () => cancelled);
    })();
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      clearInterval(lookTimer);
      stream?.getTracks().forEach((t) => t.stop());
      counter.current?.stop();
      sight.current?.stop();
      offEye();
      restEye();
    };
  }, []);

  // The shelf's looks, once a scan: the list on the page changes with every save.
  const first = useRef({ items, share: canLook });
  useEffect(() => {
    void openShelf({ ...first.current, give: (s) => (shelf.current = s), quiet: () => video.current?.paused ?? true });
  }, []);

  // A code in view. One of ours opens what it's on, here; anything else is a barcode or SKU for the
  // search box, as before.
  const readCode = async (code: string) => {
    const seen = lastCode.current;
    if (seen.busy || (seen.code === code && performance.now() - seen.at < SAME_CODE_MS)) return;
    const sticker = codeIn(code);
    if (!sticker) return onCode(code);
    lastCode.current = { code, at: performance.now(), busy: true };
    video.current?.pause();
    const id = ++run.current;
    try {
      const s = await read("readSticker", sticker);
      if (run.current !== id) return;
      if (s?.kind === "part" && !pick) return onPart(sticker);
      if (s?.kind === "item" && items.some((i) => i.id === s.id)) return setFound({ title: s.name, photo: null, ids: [s.id], photoTaken: false });
      if (s?.kind === "place") {
        const here = new Set([s.id, ...spotsOf(s.id, locations).map((p) => p.id)]);
        return setFound({ title: s.name, note: "Everything kept here", photo: null, ids: items.filter((i) => i.locationId && here.has(i.locationId)).map((i) => i.id), photoTaken: false });
      }
      toast(s?.kind === "part" ? "That's a made part, not an item of the inventory." : s ? "That was deleted from the inventory." : "No sticker has this code.", true);
    } catch {
      if (run.current !== id) return;
      toast("Couldn't reach the server.", true);
    } finally {
      lastCode.current = { code, at: performance.now(), busy: false };
    }
    void video.current?.play();
  };

  // Freeze the frame and keep the full photo (uploaded in the background: it becomes the new
  // item's picture when no store photo is picked).
  const freeze = () => {
    const v = video.current;
    if (!v?.videoWidth) return null;
    const send = shrink(v, SEND_SIZE);
    photo.current = shrink(v, PHOTO_SIZE);
    const part = partSquare(v, sight.current);
    const ring = ringCrop(v, STILL_SIZE, undefined, part);
    stillBox.current = { sx: part.sx / v.videoWidth, sy: part.sy / v.videoWidth, side: part.side / v.videoWidth };
    taught.current = { looks: sight.current?.looks() ?? null, ids: new Set() };
    v.pause();
    const full = photo.current;
    upload.current =
      canAdd && full
        ? new Promise<Blob | null>((ok) => full.toBlob(ok, "image/jpeg", 0.85))
            .then((blob) => (blob ? uploadPhoto(new File([blob], "scan.jpg", { type: "image/jpeg" })) : null))
            .then((up) => (up && !("error" in up) ? up : null))
        : null;
    return send ? { send, ring } : null;
  };

  // The live lock's button: its specs straight away, and the web search on the same photo.
  const useLock = () => {
    const live = lockedRef.current;
    const f = freeze();
    if (!live || !f) return;
    const id = ++run.current;
    setResults({ photo: f.send.toDataURL("image/jpeg", 0.7), live, spec: { loading: false, value: null }, stores: [], web: { loading: true, value: null }, shelf: shelfFor(null, live) });
    void searchWeb(id, f.send);
  };

  // Capture: the AI's specs, the web search and (once the AI names a product) the stores, all at
  // once; each fills its part of the results as it answers.
  const capture = async () => {
    const f = freeze();
    if (!f) return;
    setLooking("no");
    await lookUp(f, lockedRef.current);
  };
  const lookUp = async (f: { send: HTMLCanvasElement; ring: ReturnType<typeof ringCrop> }, live: LiveSpec | null) => {
    const id = ++run.current;
    setResults({ photo: f.send.toDataURL("image/jpeg", 0.7), live, spec: { loading: true, value: null }, stores: [], web: { loading: true, value: null }, shelf: live ? shelfFor(null, live) : [] });
    void searchWeb(id, f.send);
    // The sharp captured ring counts twice, on top of the live frames.
    const sharp = f.ring ? await (counter.current?.count(f.ring.rgba, f.ring.size) ?? Promise.resolve(null)) : null;
    const teeth = combineCounts([...frames.current, sharp, sharp], 3).teeth ?? live?.teeth ?? null;
    try {
      const res = await fetch("/api/inventory/recognize", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ image: jpegOf(f.send), teeth }) });
      const body = (await res.json().catch(() => ({ error: `The server answered ${res.status}.` }))) as { result?: Recognized; error?: string };
      if (run.current !== id) return;
      if (!res.ok || !body.result) throw new Error(body.error ?? `The server answered ${res.status}.`);
      const r = body.result;
      setResults((s) => s && { ...s, spec: { loading: false, value: r }, shelf: shelfFor(r, live) });
      if (r.name && r.searchQuery) {
        const found = await searchStores(r.searchQuery, AbortSignal.timeout(6000)).catch(() => null);
        if (run.current !== id || !found) return;
        const stores = found.groups.slice(0, 4).map(bestOffer).filter(Boolean);
        setResults((s) => s && { ...s, stores, shelf: shelfFor(r, live, stores) });
      }
    } catch (e) {
      if (run.current !== id) return;
      const error = (e as Error).message === "Failed to fetch" ? "Couldn't reach the server." : (e as Error).message;
      setResults((s) => s && { ...s, spec: { loading: false, value: null, error } });
    }
  };

  const searchWeb = async (id: number, send: HTMLCanvasElement) => {
    try {
      const res = await fetch("/api/inventory/lens", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ image: jpegOf(send) }) });
      const body = (await res.json().catch(() => ({}))) as { offers?: Offer[]; error?: string };
      if (run.current !== id) return;
      setResults((s) => s && { ...s, web: { loading: false, value: body.offers ?? [], error: body.error ?? (res.ok ? null : `The search answered ${res.status}.`) } });
    } catch {
      if (run.current === id) setResults((s) => s && { ...s, web: { loading: false, value: [], error: "Couldn't reach the server." } });
    }
  };

  const toothedCats = () => new Set(categories.filter((c) => c.fields.some((f) => f.id === "teeth")).map((c) => c.id));
  const toothed = (id: string) => toothedCats().has(items.find((i) => i.id === id)?.category ?? "");

  // Items on the shelf like it: by the AI's product and the store pages it found, or by the
  // live count (any toothed item with that many teeth).
  const shelfFor = (r: Recognized | null, live: LiveSpec | null, stores: Offer[] = []) => {
    const cats = toothedCats();
    const byAi = r ? shelfMatches(r, stores.map((o) => o.url), items) : [];
    const teeth = r?.specs.teeth ?? (live ? String(live.teeth) : null);
    const byCount = teeth && (!r || r.toothed) ? items.filter((i) => cats.has(i.category) && i.specs.teeth === teeth && (!r?.categoryId || i.category === r.categoryId)) : [];
    return [...byAi, ...byCount.filter((i) => !byAi.includes(i))].slice(0, 8);
  };

  // Looks by itself: a settled tooth count shows the shelf's gears with it at once; anything else held
  // still is asked about while the camera keeps running, so a code read meanwhile still wins.
  const small = useRef<HTMLCanvasElement | null>(null);
  const lookNow = (now: number) => {
    const v = video.current;
    const l = looks.current;
    if (!v?.videoWidth || v.paused || results || found || lastCode.current.busy) return;
    const live = lockedRef.current;
    // A count that jumps about isn't a gear's.
    if (!live) l.lockedAt = l.teeth = 0;
    else if (l.teeth !== live.teeth) Object.assign(l, { teeth: live.teeth, lockedAt: now });
    small.current ??= document.createElement("canvas");
    small.current.width = small.current.height = STEADY_SIZE;
    small.current.getContext("2d", { willReadFrequently: true })!.drawImage(v, 0, 0, STEADY_SIZE, STEADY_SIZE);
    const worth = watch.push(grayOf(small.current));
    const settled = !!live && now - l.lockedAt >= LOCK_HOLD_MS;
    // The gears with that many teeth, the likest first.
    const likest = judged.current.best;
    const place = (i: Item) => (likest.includes(i.id) ? likest.indexOf(i.id) : 99);
    const notGear = judged.current.sure > 0 && !toothed(judged.current.key);
    const byCount = settled && !notGear ? shelfFor(null, live).sort((a, b) => place(a) - place(b)) : [];
    if (l.busy || (!worth && !byCount.length)) return;
    const ask = canLook && l.n < MAX_LOOKS;
    // The device is still making up its mind, or has guesses of its own (judgeNow opens those).
    if (!byCount.length && eyeState().kind === "ready" && shelf.current?.size && (guess || judged.current.looks < (slowEye() ? 1 : 4))) return;
    if (!byCount.length && (!ask || now - l.at < LOOK_GAP_MS)) return;
    const send = shrink(v, SEND_SIZE);
    if (!send) return;
    watch.asked();
    if (byCount.length) {
      freeze();
      navigator.vibrate?.(25);
      setFound({ title: `${live!.teeth}T`, photo: send.toDataURL("image/jpeg", 0.7), ids: byCount.map((i) => i.id), looking: ask, live, photoTaken: true });
    } else setLooking("yes");
    if (ask) void askQuick(send, live, byCount.map((i) => i.id));
  };

  // The device's own answer, after each look of its eye.
  const judgeLooks = (frames: Float32Array[], now: number) => {
    const v = video.current;
    const s = shelf.current;
    const j = judged.current;
    if (!v || v.paused || !s || results || found || lastCode.current.busy) return;
    const live = lockedRef.current;
    const gears = live && new Set(shelfFor(null, live).map((i) => i.id));
    const verdict = judge(s.ids, frames);
    const key = verdict.best[0]?.itemId ?? "";
    j.looks++;
    j.best = (gears?.size ? judge(s.ids, frames, (id) => gears.has(id)) : verdict).best.map((m) => m.itemId);
    if (!key) j.any = 0;
    else j.any ||= now;
    if (key !== j.key) Object.assign(j, { key, since: now, sure: 0 });
    j.sure = verdict.alone ? j.sure + 1 : 0;
    const sure = Math.round(sureness(verdict) * 20) / 20;
    const top = j.best.slice(0, 3);
    setGuess((g) => (!top.length ? null : g && g.sure === sure && g.ids.join() === top.join() ? g : { ids: top, sure }));
    if (!key) return;
    if (live) {
      // The tooth count opens gears by itself (lookNow). But a heap of chain or a belt has "teeth" too: what's
      // surely something else opens as that, and so does a sure match while the count won't settle.
      const at = looks.current.lockedAt;
      const counting = (at > 0 && now - at >= LOCK_HOLD_MS) || now - j.any < COUNT_MS;
      if (!verdict.alone || (toothed(key) && counting)) return;
    }
    const slow = slowEye();
    if (j.sure >= (slow ? 1 : SURE_LOOKS)) return lockOn(verdict, true);
    if (slow ? j.looks >= 2 : now - j.since >= UNSURE_MS || now - j.any >= LONG_MS) lockOn(verdict, false);
  };

  // The lock closes on the part, then the window with it. Lookalikes also go to the AI, which sorts them.
  const lockOn = (verdict: Pick<Verdict, "best">, sure: boolean) => {
    const ids = verdict.best.map((m) => m.itemId);
    const best = items.find((i) => i.id === ids[0]);
    const v = video.current;
    const send = v && shrink(v, SEND_SIZE);
    if (!best || !send) return;
    freeze();
    const id = ++run.current;
    hud.current?.lock();
    navigator.vibrate?.(25);
    setLooking("no");
    const l = looks.current;
    const ask = !sure && canLook && l.n < MAX_LOOKS && !l.busy;
    const title = sure ? best.name : (categories.find((c) => c.id === best.category)?.label ?? best.name);
    window.setTimeout(() => {
      if (run.current !== id) return;
      setFound({ title, note: ids.length > 1 ? "It looks like one of these" : undefined, photo: send.toDataURL("image/jpeg", 0.7), ids, looking: ask, photoTaken: true });
      if (ask) void askQuick(send, null, ids);
    }, LOCK_ON_MS);
  };

  const askQuick = async (send: HTMLCanvasElement, live: LiveSpec | null, before: string[]) => {
    const l = looks.current;
    const id = ++run.current;
    l.busy = true;
    l.n++;
    let answer: QuickLook | null = null;
    let refused = false;
    try {
      const res = await fetch("/api/inventory/recognize", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ image: jpegOf(send), teeth: live?.teeth ?? null, quick: true }) });
      answer = res.ok ? (((await res.json()) as { look?: QuickLook }).look ?? null) : null;
      refused = !res.ok;
    } catch {
      refused = true;
    }
    l.busy = false;
    l.at = performance.now();
    if (run.current !== id) return;
    // Out of free answers, or offline: codes, the tooth count and Capture still work.
    if (refused) l.n = MAX_LOOKS;
    const ids = (answer?.itemIds ?? []).filter((i) => items.some((x) => x.id === i));
    if (before.length) {
      // The AI sorts the list that's already shown; something that isn't toothed was never a gear.
      const both = [...ids, ...before.filter((i) => !ids.includes(i))].slice(0, 8);
      const other = live && answer && ids.length && !answer.toothed ? answer.part : null;
      return setFound((f) => f && { ...f, ids: other ? ids : both, looking: false, ...(other ? { title: other, live: null } : {}) });
    }
    if (!ids.length) return setLooking(refused ? "off" : "unsure");
    if (video.current?.paused) return;
    freeze();
    setLooking("no");
    setFound({ title: answer!.part, note: ids.length > 1 ? "It looks like one of these" : undefined, photo: send.toDataURL("image/jpeg", 0.7), ids, live, photoTaken: true });
  };

  useEffect(() => {
    done.current = (code) => void readCode(code);
    look.current = lookNow;
    judgeNow.current = judgeLooks;
  });

  // The add window; with no store photo picked, the scan's own photo is the item's.
  const addNew = async (draft: Partial<Draft>) => {
    if (!draft.imageUrl && upload.current) {
      setSaving(true);
      const up = await upload.current;
      if (up) draft = { ...draft, photo: up };
    }
    onNew(draft);
  };

  const again = () => {
    run.current++;
    setResults(null);
    setFound(null);
    setLooking("no");
    looks.current = { busy: false, n: 0, at: performance.now(), lockedAt: 0, teeth: 0 };
    lastCode.current.at = performance.now();
    watch.reset();
    judged.current = { key: "", since: 0, any: 0, sure: 0, looks: 0, best: [] };
    setGuess(null);
    sight.current?.forget();
    hud.current?.look();
    frames.current = [];
    lockedRef.current = null;
    setLocked(null);
    void video.current?.play();
  };

  // None of the items it showed: the same photo looked up on the web, to add it.
  const none = () => {
    const full = photo.current;
    const send = full && shrink(full, SEND_SIZE);
    if (!full || !send) return;
    const live = found?.live ?? null;
    const at = stillBox.current ?? undefined;
    setFound(null);
    void lookUp({ send, ring: live ? ringCrop(full, STILL_SIZE, undefined, at && { sx: at.sx * full.width, sy: at.sy * full.width, side: at.side * full.width }) : null }, live);
  };
  // Taken as this item: the eye knows it by this look too from now on.
  const teach = (item: Item) => {
    const t = taught.current;
    if (!found?.photoTaken || !t.looks || t.ids.has(item.id) || !canLook) return;
    t.ids.add(item.id);
    learn(item.id, t.looks);
  };
  const guesses = guess?.ids.flatMap((id) => items.find((i) => i.id === id) ?? []) ?? [];
  const open = (m: Item) => {
    onClose();
    openItem(m.id, m);
  };

  return (
    <div className="space-y-3">
      <div className={`relative overflow-hidden rounded-lg bg-black ${results || found ? "hidden" : ""}`}>
        <video ref={video} className={`block h-auto w-full ${mirror ? "-scale-x-100" : ""}`} muted playsInline />
        {/* The camera's picture drawn again with the scanner's light, and its lines (scan/hud.ts). */}
        <canvas ref={glass} className={`pointer-events-none absolute inset-0 h-full w-full opacity-0 ${mirror ? "-scale-x-100" : ""}`} />
        <canvas ref={overlay} className={`pointer-events-none absolute inset-0 h-full w-full ${mirror ? "-scale-x-100" : ""}`} />
        {/* The lock's reading, riding just above the part. */}
        <div ref={chip} className="absolute top-0 left-0 opacity-0 transition-opacity duration-150" style={{ willChange: "transform" }}>
          {locked && (
            <div className="flex items-center gap-2 rounded-full border border-emerald-400/70 bg-black/75 py-1 pr-1 pl-3 text-sm font-semibold whitespace-nowrap text-emerald-300 shadow-lg backdrop-blur">
              <span className="tabular-nums">
                {locked.teeth}T{locked.bore ? ` · ${locked.bore === "hex" ? "hex" : "round"} bore` : ""}
              </span>
              {canAdd && (
                <button type="button" className="rounded-full bg-emerald-500 px-3 py-1.5 text-white active:scale-[0.96]" onClick={useLock} {...costHint(CALL_COSTS.lens)}>
                  Use →
                </button>
              )}
            </div>
          )}
        </div>
        {/* What it's leaning to: a tap says it's that one. */}
        {!locked && guesses.length > 0 && (
          <div className="absolute inset-x-2 bottom-2 flex justify-center gap-1.5">
            {guesses.map((i, n) => (
              <button
                key={i.id}
                type="button"
                onClick={() => lockOn({ best: [i, ...guesses.filter((x) => x !== i)].map((x) => ({ itemId: x.id, score: 1 })) }, true)}
                className={`relative flex min-h-11 min-w-0 items-center gap-2 overflow-hidden rounded-lg border bg-black/70 py-1 pr-2.5 pl-1 text-left text-sm font-semibold backdrop-blur active:scale-[0.97] ${n ? "hidden border-white/20 text-white/75 sm:flex" : "border-emerald-400/70 text-emerald-300"}`}
              >
                {i.thumbUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
                  <img src={i.thumbUrl} alt="" className="h-9 w-9 shrink-0 rounded bg-white object-contain p-0.5" />
                )}
                <span dir="auto" translate="no" className="truncate">{i.name}</span>
                {n === 0 && <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-emerald-400 transition-transform duration-200" style={{ transform: `scaleX(${guess!.sure})` }} />}
              </button>
            ))}
          </div>
        )}
        {eye.kind === "loading" && eye.share > 0 && eye.share < 1 && !guesses.length && looking === "no" && (
          <p role="status" className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/75 px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap text-white backdrop-blur">
            {`Getting the scanner ready, ${Math.round(eye.share * 100)}%`}
          </p>
        )}
        {looking !== "no" && !locked && !guesses.length && (
          <p role="status" className={`absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/75 px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap text-white backdrop-blur ${looking === "yes" ? "animate-pulse" : ""}`}>
            {looking === "yes" ? "Looking…" : looking === "unsure" ? "Not sure. Move closer or turn it" : "Can't recognize parts right now"}
          </p>
        )}
      </div>

      {found ? (
        <ScanFound
          title={found.title}
          note={found.note}
          photo={found.photo}
          items={found.ids.flatMap((id) => items.find((i) => i.id === id) ?? [])}
          categories={categories}
          locations={locations}
          pick={pick}
          looking={found.looking}
          onTaken={teach}
          onOpenItem={open}
          onAgain={again}
          onNone={canAdd && found.photoTaken ? none : undefined}
          onDone={onClose}
        />
      ) : results ? (
        <ScanResults
          photo={results.photo}
          live={results.live}
          spec={results.spec}
          shelf={results.shelf}
          offers={{ loading: results.web.loading, value: mergeOffers(results.stores, results.web.value ?? []), error: results.web.error }}
          categories={categories}
          onNew={(d) => void addNew(d)}
          pick={pick}
          onOpenItem={open}
          onAgain={again}
        />
      ) : (
        canAdd && (
          <button type="button" className="btn-primary min-h-12 w-full text-lg active:scale-[0.98]" disabled={!!camError} onClick={() => void capture()} {...costHint(CALL_COSTS.gemini, CALL_COSTS.lens)}>
            📷 Capture
          </button>
        )
      )}
      {saving && <p className="animate-pulse text-sm text-muted">Saving the photo…</p>}
      {/* No how-to text under Capture (Harel, 2026-11-12); only a camera problem shows. */}
      {camError && <p className="text-sm text-rose-600">{camError}</p>}
    </div>
  );
}

// Round the part that was found, or the middle of the picture.
function partSquare(v: HTMLVideoElement, sight: Sight | null) {
  if (!sight?.view.box) return ringBox(v.videoWidth, v.videoHeight);
  const s = sight.square();
  return { sx: s.x, sy: s.y, side: s.side };
}
// A device with no graphics chip for it looks about once a second: fewer looks have to do.
const slowEye = () => {
  const e = eyeState();
  return e.kind === "ready" && e.chip === "cpu";
};
