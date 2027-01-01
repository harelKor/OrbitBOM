"use client";

import { CALL_COSTS, costHint } from "@/config/callCosts";
import { useEffect, useRef, useState } from "react";
import { holdScan } from "@/components/scan/busy";
import { keepScan, type KeptScan } from "@/components/scan/keepScan";
import { createMatEye, type MatEye } from "@/components/scan/matEye";
import { useCan } from "@/components/shell/ModeContext";
import { useHelpTopic } from "@/components/tutorials/helpTopic";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { spotsOf } from "@/lib/inventory/places";
import type { Offer } from "@/lib/inventory/productGroups";
import { read } from "@/lib/reads";
import type { Recognized } from "@/lib/recognize/answer";
import { answer, fitItems, unanswer, type Reading } from "@/lib/recognize/match";
import type { QuickLook } from "@/lib/recognize/quick";
import { isToothed, joinAi, matReading, nextMove, readingOf, type Teeth } from "@/lib/recognize/reading";
import { shelfMatches } from "@/lib/recognize/shelf";
import { ringIn, settle } from "@/lib/recognize/tips";
import type { OnMat } from "@/lib/scan/matTalk";
import { NO_PARTS, type PartHit, type PartVerdict } from "@/lib/scan/parts";
import { MOST_OFFERS, type ScanOffer, type ScanRead, type ScanWay } from "@/lib/scan/record";
import { codeIn } from "@/lib/stickers/code";
import { bestOffer, searchStores } from "../AddBox";
import { useInventoryPopup } from "../InventoryPopup";
import type { Draft } from "../ItemForm";
import { uploadPhoto } from "../photo";
import type { InvCategory, Item, Location } from "../types";
import { focusOn, openCamera, setTorch, torchOf } from "./camera";
import { readCodes } from "./codes";
import { startCounter, type Count, type Counter } from "./counter";
import { grayOf, jpegOf, ringBox, ringCrop, shrink } from "./frame";
import { startHud, type Hud } from "./hud";
import { ScanAnswer } from "./ScanAnswer";
import { ScanFound, type ScanPick } from "./ScanFound";
import { mergeOffers, ScanResults, type LiveSpec, type Pending } from "./ScanResults";
import { startSight, type MatHint, type Sight } from "./sight";
import { STEADY_SIZE, steadyWatch } from "./steady";

// The camera of Scan (plan/scan-2.md, Harel 2026-12-31), used by Inventory's Scan, lending's picking and the Scan
// beside the search. A barcode or SKU goes to whoever opened it; a QR code of ours opens what it's on. A part lying
// on the printed mat is measured (sight.ts, lib/scan/): its shape is held against the robots' parts, its size against
// our items. Without the mat a gear, sprocket or pulley has its teeth counted (counter.ts), and what's held still is
// shown to the AI, which reads labels and names products. Our items are then held against what is known, by name
// and fields (match.ts). Capture stays for what the shelf doesn't have. The scanner's light is hud.ts. Every scan is
// kept with what was picked (keepScan.ts).
// On laptops too, with their own camera (Harel, 2026-12-27): it faces you, so its picture is mirrored.

const FRAMES = 8; // live counts voted on
const LIVE_MIN_MS = 60; // live counts run back to back, but not faster than this
const SEND_SIZE = 704;
const PHOTO_SIZE = 1200;
const LOOK_EVERY_MS = 180; // how often the picture is checked for being still
const RING_SEEN = 0.5; // a ring of teeth this sure gets the light
const BARE_MS = 1200; // the mat isn't there and no teeth are counted this long: the AI may see what it is
const LOOK_GAP_MS = 2500; // between two questions to the AI by itself
const MAX_LOOKS = 5; // by itself, until Scan again: a camera left open doesn't spend the day's answers
const LOCK_ON_MS = 200; // the lock closing on the part, before the window
const PARTS_WAIT_MS = 8000; // for the robots' parts to be compared; the window then fills in when they are
const NET_WAIT_MS = 5000; // the first scan fetches the tooth network
const CROPS = [1.12, 1.22, 1.34]; // the squares round a part on the mat its teeth are counted in
const SHAPED = 0.85; // a robot's part whose outline is this much the same comes before the items
const ROUND = 0.8; // a gear seen at a slant is still this round
const SAME_CODE_MS = 3000; // after Scan again, the code still in view waits this long; a barcode has to be out of view for it

// The robots' parts, looked for beside the items (components/scan/useRobotParts.tsx).
export type BomFinder = {
  look: (eye: MatEye) => Promise<PartVerdict>; // the part on the mat has just been measured: which it could be
  forget: () => void; // another part comes
  // What it found, or could look for. `teeth`: counted; `folded`: ours fit already, so it's a line to open.
  show: (photo: string, known: { teeth: string | null; folded: boolean; onPick: (partId: string) => void }) => React.ReactNode;
};

type Results = { photo: string | null; live: LiveSpec | null; spec: Pending<Recognized>; stores: Offer[]; web: Pending<Offer[]>; shelf: Item[] };
// `ids`: the items a code stands for, read from the page's list so a Take shows at once.
type Coded = { title: string; note?: string; ids: string[] };
type Found = { base: Reading; said: { field: string; value: string | null }[]; photo: string; looking: boolean; parts: "first" | "after"; size?: string };

export function Scanner({
  canAdd,
  items,
  categories,
  locations,
  pick,
  bom,
  waiting = false,
  hold = false,
  onCode,
  onPart,
  onNew,
  onTook,
  onClose,
}: {
  canAdd: boolean;
  items: Item[];
  categories: InvCategory[];
  locations: Location[];
  pick?: ScanPick;
  bom?: BomFinder;
  waiting?: boolean; // the items are still on their way: the camera runs, nothing opens yet
  hold?: boolean; // a question or a save about the last one is open: nothing in view counts
  onCode: (code: string) => void;
  onPart: (code: string) => void;
  onNew: (over: Partial<Draft>) => void;
  onTook?: () => void; // the counts changed
  onClose: () => void;
}) {
  const { openItem } = useInventoryPopup();
  useHelpTopic("scan");
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const glass = useRef<HTMLCanvasElement>(null);
  const chip = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const sight = useRef<Sight | null>(null);
  const eye = useRef<MatEye | null>(null);
  const hud = useRef<Hud | null>(null);
  const counter = useRef<Counter | null>(null);
  const photo = useRef<HTMLCanvasElement | null>(null);
  const upload = useRef<Promise<{ key: string; preview: string } | null> | null>(null);
  const [saving, setSaving] = useState(false);
  // A camera that faces you is shown mirrored, so a part moves the way your hand does. Only the
  // picture on screen: what is read and photographed stays as it is.
  const [mirror, setMirror] = useState(false);
  const mirrored = useRef(false);
  // The torch: its track when the phone lets the page switch it (null: no button), and whether it's lit.
  const [torch, setTorchTrack] = useState<MediaStreamTrack | null>(null);
  const [lit, setLit] = useState(false);
  const canLook = useCan("work"); // the AI's free answers are for the teams (the route checks too)

  // Its teeth, and since when they've shown: without the mat that's what opens the window.
  const teeth = useRef<Teeth>({ teeth: null, ring: 0 });
  const since = useRef({ toothed: 0, count: 0, counted: 0, bare: 0 });
  const counts = useRef<(Count | null)[]>([]);
  const locking = useRef(false);
  const [kept, setKept] = useState<KeptScan | null>(null); // this scan, as it's remembered
  // The same, on screen: what the chip above the part says, and what the person should do.
  const [says, setSays] = useState("");
  const saysRef = useRef("");
  const [flat, setFlat] = useState(false);
  const [mat, setMat] = useState<MatHint>("none");
  const [working, setWorking] = useState<"measure" | "compare" | null>(null);

  const run = useRef(0); // the current capture; answers from an older one are dropped
  const [results, setResults] = useState<Results | null>(null);
  const [coded, setCoded] = useState<Coded | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [looking, setLooking] = useState<"no" | "yes" | "unsure" | "off">("no");
  const [watch] = useState(steadyWatch);
  const asks = useRef({ busy: false, n: 0, at: 0 });
  const lastCode = useRef({ code: "", at: 0, busy: false });
  const seenCodes = useRef(new Map<string, number>()); // each code → when it was last in view
  const latest = useRef<{ code: (code: string) => void; still: (now: number) => void; mat: (hint: MatHint, part: OnMat | null) => void; lying: (part: OnMat, photo: HTMLCanvasElement) => void; counted: () => void }>({ code() {}, still() {}, mat() {}, lying() {}, counted() {} });
  const closed = useRef(false);

  // The camera, a barcode reader on it (codes.ts), the mat looked for (sight.ts), teeth counted back to back in a
  // worker, and the light drawn over it every frame.
  useEffect(() => {
    let cancelled = false;
    closed.current = false;
    const letGo = holdScan(); // the background reading of shapes waits meanwhile
    let stream: MediaStream | null = null;
    let stillTimer = 0;
    let frame = 0;
    const work = document.createElement("canvas");
    counter.current = startCounter();
    const mats = (eye.current = createMatEye());
    const paint = (time: number) => {
      if (cancelled) return;
      const v = video.current;
      if (v?.videoWidth && hud.current && sight.current && v.clientWidth) {
        const h = hud.current;
        if (!v.paused) {
          if (teeth.current.teeth) h.lock();
          else h.look();
        }
        h.draw(v, sight.current.view, time);
        if (chip.current) {
          const at = h.top();
          const x = Math.min(0.72, Math.max(0.28, mirrored.current ? 1 - at.x : at.x)) * v.clientWidth;
          chip.current.style.transform = `translate(${x}px, ${Math.max(52, at.y * v.clientHeight - 16)}px) translate(-50%, -100%)`;
          chip.current.style.opacity = saysRef.current && sight.current.view.box ? "1" : "0";
        }
      }
      frame = requestAnimationFrame(paint);
    };
    const count = async () => {
      while (!cancelled) {
        const started = ms();
        const v = video.current;
        // On the mat its teeth are counted on the sharp photo.
        if (v && !v.paused && v.videoWidth && !sight.current?.onMat()) {
          const box = ringBox(v.videoWidth, v.videoHeight);
          const crop = ringCrop(v, counter.current!.size, work, box);
          const c = crop ? await counter.current!.count(crop.rgba, crop.size) : null;
          if (cancelled) return;
          counts.current = [...counts.current, c].slice(-FRAMES);
          sight.current?.ring(c?.round && c.ring > RING_SEEN ? ringIn(c.round, crop!.size) : null, counter.current!.size, box);
          latest.current.counted();
        }
        await new Promise((r) => setTimeout(r, Math.max(16, LIVE_MIN_MS - (ms() - started))));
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
        if (!cancelled) setTorchTrack(torchOf(stream));
      } catch {
        setCamError("Couldn't open the camera. Allow camera access for this site, or type the name.");
        return;
      }
      const v = video.current;
      if (cancelled || !v || !glass.current || !overlay.current) return;
      sight.current = startSight(v, mats, (hint, part) => latest.current.mat(hint, part), (part, sharp) => latest.current.lying(part, sharp));
      hud.current = startHud(glass.current, overlay.current);
      frame = requestAnimationFrame(paint);
      void count();
      stillTimer = window.setInterval(() => latest.current.still(ms()), LOOK_EVERY_MS);
      void readCodes(v, (code) => latest.current.code(code), () => cancelled);
    })();
    return () => {
      cancelled = true;
      closed.current = true;
      letGo();
      cancelAnimationFrame(frame);
      clearInterval(stillTimer);
      const light = torchOf(stream);
      const off = light ? setTorch(light, false) : Promise.resolve(false);
      const tracks = stream?.getTracks() ?? [];
      void off.finally(() => tracks.forEach((t) => t.stop()));
      counter.current?.stop();
      sight.current?.stop();
      mats.stop();
    };
  }, []);

  // A code in view. One of ours opens what it's on, here; anything else is a barcode or SKU for the
  // search box, as before.
  const readCode = async (code: string) => {
    const seen = lastCode.current;
    const sticker = codeIn(code);
    // One left in view is read several times a second. A barcode, and any code while things are ticked
    // one after another, counts again only after it was out of view for a while: two boxes in view, or a
    // slow save, never count one twice (2026-12-31).
    if (!sticker || pick?.one) {
      const before = seenCodes.current.get(code) ?? -Infinity;
      seenCodes.current.set(code, ms());
      if (hold || ms() - before < SAME_CODE_MS) return;
    }
    if (seen.busy || hold || (seen.code === code && ms() - seen.at < SAME_CODE_MS)) return;
    if (!sticker) return onCode(code);
    if (waiting) return;
    lastCode.current = { code, at: ms(), busy: true };
    video.current?.pause();
    const id = ++run.current;
    try {
      const s = await read("readSticker", sticker);
      if (run.current !== id) return;
      // A made part's sticker while ticking (the Pit): it's ticked, and the camera goes on.
      if (s?.kind === "part" && pick?.one?.part) pick.one.part(s.partIds);
      else {
        if (s?.kind === "part" && !pick) return onPart(sticker);
        if (s?.kind === "item" && items.some((i) => i.id === s.id)) return setCoded({ title: s.name, ids: [s.id] });
        if (s?.kind === "place") {
          const here = new Set([s.id, ...spotsOf(s.id, locations).map((p) => p.id)]);
          return setCoded({ title: s.name, note: "Everything kept here", ids: items.filter((i) => i.locationId && here.has(i.locationId)).map((i) => i.id) });
        }
        toast(s?.kind === "part" ? "That's a made part, not an item of the inventory." : s ? "That was deleted from the inventory." : "No sticker has this code.", true);
      }
    } catch {
      if (run.current !== id) return;
      toast("Couldn't reach the server.", true);
    } finally {
      lastCode.current = { code, at: ms(), busy: false };
    }
    void video.current?.play();
  };

  // Freeze the frame and keep the full photo (uploaded in the background: it becomes the new
  // item's picture when no store photo is picked).
  const freeze = (sharp?: HTMLCanvasElement) => {
    const v = video.current;
    if (!v?.videoWidth) return null;
    const send = shrink(sharp ?? v, SEND_SIZE);
    photo.current = shrink(sharp ?? v, PHOTO_SIZE);
    v.pause();
    const full = photo.current;
    upload.current =
      canAdd && full
        ? new Promise<Blob | null>((ok) => full.toBlob(ok, "image/jpeg", 0.85))
            .then((blob) => (blob ? uploadPhoto(new File([blob], "scan.jpg", { type: "image/jpeg" })) : null))
            .then((up) => (up && !("error" in up) ? up : null))
        : null;
    return send;
  };

  // ---- working it out ----

  const idle = () => !hold && !!video.current && !video.current.paused && !results && !found && !coded && !locking.current && !lastCode.current.busy;

  // A tap focuses the lens there, where the phone lets a page do that.
  const tapped = (e: React.MouseEvent<HTMLVideoElement>) => {
    const v = e.currentTarget;
    if (!idle()) return;
    const r = v.getBoundingClientRect();
    const [x, y] = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
    setLooking("no");
    focusOn(v.srcObject as MediaStream | null, { x: mirror ? 1 - x : x, y });
    if (!mark.current) return;
    Object.assign(mark.current.style, { left: `${x * 100}%`, top: `${y * 100}%` });
    mark.current.animate([{ opacity: 0, transform: "translate(-50%, -50%) scale(1.4)" }, { opacity: 1, transform: "translate(-50%, -50%) scale(1)", offset: 0.25 }, { opacity: 1, transform: "translate(-50%, -50%) scale(1)", offset: 0.7 }, { opacity: 0, transform: "translate(-50%, -50%) scale(1)" }], { duration: 700, easing: "ease-out" });
  };
  const show = (text: string) => {
    if (saysRef.current === text) return;
    saysRef.current = text;
    setSays(text);
  };
  const forgetTeeth = () => {
    teeth.current = { teeth: null, ring: 0 };
    since.current = { toothed: 0, count: 0, counted: 0, bare: 0 };
    counts.current = [];
    setFlat(false);
  };

  // What the mat has to say, several times a second: the part's size as it's laid down, or what to change.
  const onMat = (hint: MatHint, part: OnMat | null) => {
    if (!idle()) return;
    setMat(hint);
    if (hint !== "none" && hint !== "half") {
      if (since.current.toothed || counts.current.length) forgetTeeth();
      setLooking("no");
      show(part ? `${Math.round(part.size[0])} × ${Math.round(part.size[1])} mm` : "");
    }
  };

  // Its teeth, on the sharp photo: three squares round it have to agree, as three frames would.
  const teethOn = async (part: OnMat, sharp: HTMLCanvasElement): Promise<Teeth> => {
    const c = counter.current;
    if (!c || part.size[1] < ROUND * part.size[0] || part.measured?.loop) return { teeth: null, ring: 0 };
    await c.opened(NET_WAIT_MS);
    const xs = part.outline.map((p) => p[0]);
    const ys = part.outline.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const all: (Count | null)[] = [];
    for (const room of CROPS) {
      const side = Math.max(x1 - x0, y1 - y0) * room;
      const crop = ringCrop(sharp, c.size, undefined, { sx: (x0 + x1 - side) / 2, sy: (y0 + y1 - side) / 2, side });
      if (crop) all.push(await c.count(crop.rgba, crop.size));
    }
    const seen = all.filter((a) => !!a);
    return { teeth: settle(seen), ring: seen.length ? seen.reduce((n, a) => n + a.ring, 0) / seen.length : 0 };
  };

  // A part lies still on the mat: its sharp photo is measured, then held against our items and the robots' parts.
  const lying = async (part: OnMat, sharp: HTMLCanvasElement) => {
    if (!idle() || waiting || !part.measured || !eye.current) return;
    const from = ms();
    const send = freeze(sharp);
    if (!send) return;
    locking.current = true;
    const id = ++run.current;
    const m = part.measured;
    hud.current?.lock();
    navigator.vibrate?.(25);
    setMat("part");
    setWorking("measure");
    show(`${part.size[0].toFixed(1)} × ${part.size[1].toFixed(1)} mm`);
    const comparing = bom?.look(eye.current) ?? null;
    const t = await teethOn(part, sharp);
    if (run.current !== id) return;
    if (t.teeth) show(`${t.teeth}T`);
    let base = matReading(m, part.cam, t, items, categories);
    let parts = NO_PARTS;
    const best = () => Math.min(...Object.values(base.size ?? {}));
    // Counted teeth or a belt that fits: it's one of ours, and the robots' parts are a line under it.
    const plain = !!comparing && !((t.teeth || m.loop) && best() < 1);
    if (plain) {
      setWorking("compare");
      parts = await Promise.race([comparing!, new Promise<PartVerdict>((r) => setTimeout(() => r(NO_PARTS), PARTS_WAIT_MS))]);
      if (run.current !== id) return;
    }
    // The bought ones are items of ours: those go into the one list, and their 3D shape counts for them.
    const ours = new Set(items.map((i) => i.id));
    const isOurs = (h: PartHit) => !!h.itemId && ours.has(h.itemId);
    const bought = parts.best.filter(isOurs);
    const made = parts.best.filter((h) => !isOurs(h));
    base = { ...base, like: { ...base.like, ...Object.fromEntries(bought.map((h) => [h.itemId!, h.score])) } };
    const fit = fitItems(base, items, categories);
    const round = part.size[1] > 0.95 * part.size[0];
    const first = plain && made.length > 0 && !(bought[0]?.score > made[0].score) && (!fit.items.length || (made[0].score >= SHAPED && !(round && best() < 1)));
    setWorking(null);
    opened("mat", { base, send, first, made, ms: ms() - from, read: { mat: part.mat, size: part.size.map(tenth), hole: m.hole ? tenth(m.hole.wide.reduce((a, b) => a + b, 0) / m.hole.wide.length) : undefined, loop: m.loop ? tenth(m.loop) : undefined, screw: m.screw && { long: tenth(m.screw.long), head: tenth(m.screw.head), headLong: tenth(m.screw.headLong), shank: tenth(m.screw.shank) }, teeth: t.teeth ?? undefined } });
  };

  // The window, with what it is. The AI is asked too when several of ours fit.
  const opened = (way: ScanWay, o: { base: Reading; send: HTMLCanvasElement; first: boolean; made: PartHit[]; read: ScanRead; ms: number }) => {
    const fit = fitItems(o.base, items, categories);
    const a = asks.current;
    const ask = !o.first && way !== "ai" && canLook && a.n < MAX_LOOKS && !a.busy && fit.items.length !== 1;
    const keep = (r: Reading) => {
      const list = fitItems(r, items, categories);
      const offered: ScanOffer[] = [...list.items, ...list.partly].slice(0, MOST_OFFERS / 2).map((i) => ({ item: i.id, score: r.size?.[i.id] === undefined ? undefined : hundredth(r.size[i.id]) }));
      setKept(keepScan({ way, read: { ...o.read, text: r.text || undefined, ms: Math.round(o.ms) }, offered: [...offered, ...o.made.slice(0, MOST_OFFERS / 2).map((h) => ({ part: h.partIds[0], score: hundredth(h.score) }))], photo: jpegOf(o.send) }));
    };
    setLooking("no");
    setFound({ base: o.base, said: [], photo: o.send.toDataURL("image/jpeg", 0.7), looking: ask, parts: o.first ? "first" : "after", size: o.read.size && `${o.read.size[0]} × ${o.read.size[1]} mm` });
    if (ask) void askAi(o.send, o.base, keep);
    else keep(o.base);
  };

  // After each count of its teeth, without the mat.
  const counted = () => {
    if (!idle()) return;
    const now = ms();
    const t = since.current;
    const rings = counts.current.map((c) => c?.ring ?? 0);
    const s = (teeth.current = { teeth: settle(counts.current), ring: rings.length >= 3 ? rings.reduce((a, b) => a + b, 0) / rings.length : 0 });
    if ((s.teeth ?? 0) !== t.count) Object.assign(t, { count: s.teeth ?? 0, counted: now });
    t.toothed = isToothed(s) ? t.toothed || now : 0;
    t.bare = isToothed(s) ? 0 : t.bare || now;
    show(s.teeth ? `${s.teeth}T` : "");
    const move = nextMove(s, { toothed: t.toothed ? now - t.toothed : 0, counted: t.count ? now - t.counted : 0 });
    setFlat(move === "flat");
    if (move === "open") lockOn();
  };

  // The lock closes on the part, then the window opens with what it is.
  const lockOn = () => {
    if (locking.current || waiting) return;
    const s = teeth.current;
    const base = readingOf(s, categories);
    const send = freeze();
    if (!send) return;
    locking.current = true;
    const id = ++run.current;
    hud.current?.lock();
    navigator.vibrate?.(25);
    const took = ms() - since.current.toothed;
    window.setTimeout(() => {
      if (run.current === id) opened("teeth", { base, send, first: false, made: [], ms: took, read: { teeth: s.teeth ?? undefined } });
    }, LOCK_ON_MS);
  };

  // Held still without the mat, and no teeth: the AI is asked while the camera keeps running, so a code read
  // meanwhile still wins.
  const small = useRef<HTMLCanvasElement | null>(null);
  const still = (now: number) => {
    const v = video.current;
    if (!v?.videoWidth || !idle() || waiting) return;
    small.current ??= document.createElement("canvas");
    small.current.width = small.current.height = STEADY_SIZE;
    small.current.getContext("2d", { willReadFrequently: true })!.drawImage(v, 0, 0, STEADY_SIZE, STEADY_SIZE);
    const worth = watch.push(grayOf(small.current));
    const a = asks.current;
    if (!worth || a.busy || !canLook || a.n >= MAX_LOOKS || now - a.at < LOOK_GAP_MS || mat !== "none") return;
    if (isToothed(teeth.current) || !since.current.bare || now - since.current.bare < BARE_MS) return;
    const send = shrink(v, SEND_SIZE);
    if (!send) return;
    watch.asked();
    setLooking("yes");
    void askAi(send, null);
  };

  // What it is, what's printed on it and which of ours it could be, from the AI: joined to what the device
  // read, and held to the same rules (reading.ts).
  const askAi = async (send: HTMLCanvasElement, base: Reading | null, then?: (r: Reading) => void) => {
    const from = ms();
    const a = asks.current;
    const id = ++run.current;
    a.busy = true;
    a.n++;
    let look: QuickLook | null = null;
    let refused = false;
    try {
      const res = await fetch("/api/inventory/recognize", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ image: jpegOf(send), teeth: base ? (Number(base.must.teeth?.[0]) || null) : null, quick: true }) });
      look = res.ok ? (((await res.json()) as { look?: QuickLook }).look ?? null) : null;
      refused = !res.ok;
    } catch {
      refused = true;
    }
    a.busy = false;
    a.at = ms();
    if (run.current !== id) return;
    // Out of free answers, or offline: codes, the device's own reading and Capture still work.
    if (refused) a.n = MAX_LOOKS;
    if (base) {
      const joined = look ? joinAi(base, look, items, categories) : base;
      setFound((f) => f && { ...f, looking: false, base: joined });
      return then?.(joined);
    }
    if (!look || (!look.itemIds.length && !look.category)) return setLooking(refused ? "off" : "unsure");
    if (!idle()) return;
    const joined = joinAi(readingOf(teeth.current, categories), look, items, categories);
    if (!fitItems(joined, items, categories).items.length && !Object.keys(joined.must).length) return setLooking("unsure");
    freeze();
    opened("ai", { base: joined, send, first: false, made: [], ms: ms() - from, read: { text: look.part || undefined } });
  };

  // ---- Capture: looked up on the web ----

  // The AI's specs, the web search and (once the AI names a product) the stores, all at once; each
  // fills its part of the results as it answers.
  const lookUp = async (send: HTMLCanvasElement, known: Reading | null) => {
    const id = ++run.current;
    const count = Number(known?.must.teeth?.[0]) || null;
    const live: LiveSpec | null = count ? { teeth: count, bore: null } : null;
    const near = known ? fitItems(known, items, categories).items.slice(0, 6) : [];
    setLooking("no");
    setResults({ photo: send.toDataURL("image/jpeg", 0.7), live, spec: { loading: true, value: null }, stores: [], web: { loading: true, value: null }, shelf: near });
    void searchWeb(id, send);
    try {
      const res = await fetch("/api/inventory/recognize", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ image: jpegOf(send), teeth: count }) });
      const body = (await res.json().catch(() => ({ error: `The server answered ${res.status}.` }))) as { result?: Recognized; error?: string };
      if (run.current !== id) return;
      if (!res.ok || !body.result) throw new Error(body.error ?? `The server answered ${res.status}.`);
      const r = body.result;
      const shelf = shelfFor(r, near);
      setResults((s) => s && { ...s, spec: { loading: false, value: r }, shelf });
      setKept(keepScan({ way: "web", read: { text: r.name.slice(0, 200) || undefined, teeth: count ?? undefined }, offered: shelf.map((i) => ({ item: i.id })), photo: jpegOf(send) }));
      if (r.name && r.searchQuery) {
        const hits = await searchStores(r.searchQuery, AbortSignal.timeout(6000)).catch(() => null);
        if (run.current !== id || !hits) return;
        const stores = hits.groups.slice(0, 4).map(bestOffer).filter(Boolean);
        setResults((s) => s && { ...s, stores, shelf: shelfFor(r, near, stores) });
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

  // Ours like it: by the AI's product and the store pages it found, then by its kind and what's certain.
  const shelfFor = (r: Recognized, near: Item[], stores: Offer[] = []) => {
    const byAi = shelfMatches(r, stores.map((o) => o.url), items);
    const count = r.specs.teeth;
    const bySpec = r.categoryId && count ? fitItems({ categories: [r.categoryId], must: { teeth: [count] }, lean: {}, text: "", like: {} }, items, categories).items : near;
    return [...new Set([...byAi, ...bySpec])].slice(0, 8);
  };

  useEffect(() => {
    latest.current = { code: (code) => void readCode(code), still, mat: onMat, lying: (part, sharp) => void lying(part, sharp), counted };
  });

  // The add window; with no store photo picked, the scan's own photo is the item's.
  const addNew = async (draft: Partial<Draft>) => {
    if (!draft.imageUrl && upload.current) {
      setSaving(true);
      const up = await upload.current;
      if (closed.current) return;
      if (up) draft = { ...draft, photo: up };
    }
    onNew(draft);
  };

  const again = () => {
    run.current++;
    locking.current = false;
    setResults(null);
    setFound(null);
    setCoded(null);
    setLooking("no");
    setWorking(null);
    setMat("none");
    forgetTeeth();
    show("");
    setKept(null);
    asks.current = { busy: false, n: 0, at: ms() };
    lastCode.current.at = ms();
    watch.reset();
    sight.current?.forget();
    bom?.forget();
    hud.current?.look();
    void video.current?.play();
  };

  // None of the items it showed: the same photo looked up on the web, to add it.
  const none = (known: Reading) => {
    const send = photo.current && shrink(photo.current, SEND_SIZE);
    if (!send) return;
    kept?.picked({ none: true });
    setFound(null);
    void lookUp(send, known);
  };
  const open = (m: Item) => {
    kept?.picked({ item: m.id });
    onClose();
    openItem(m.id, m);
  };
  const reading = found && found.said.reduce((r, a) => (a.value === null ? unanswer(r, a.field) : answer(r, a.field, a.value)), found.base);
  const say = (field: string, value: string | null) => setFound((f) => f && { ...f, said: [...f.said.filter((a) => a.field !== field), { field, value }] });

  const hint = working
    ? { text: working === "measure" ? "Measuring…" : "Comparing with the robots' parts…", pulse: true }
    : flat
      ? { text: "Hold it flat to the camera", pulse: false }
      : MAT_SAYS[mat]
        ? { text: MAT_SAYS[mat], pulse: false }
        : looking === "no" || says
          ? null
          : { text: looking === "yes" ? "Looking…" : looking === "unsure" ? "Not sure. Put it on the mat" : "Can't recognize parts right now", pulse: looking === "yes" };

  return (
    <div className="space-y-3">
      <div className={`relative overflow-hidden rounded-lg bg-black ${results || found || coded ? "hidden" : ""}`}>
        <video ref={video} className={`block h-auto w-full ${mirror ? "-scale-x-100" : ""}`} muted playsInline onClick={tapped} />
        {/* The camera's picture drawn again with the scanner's light, and its lines (hud.ts). */}
        <canvas ref={glass} className={`pointer-events-none absolute inset-0 h-full w-full opacity-0 ${mirror ? "-scale-x-100" : ""}`} />
        <canvas ref={overlay} className={`pointer-events-none absolute inset-0 h-full w-full ${mirror ? "-scale-x-100" : ""}`} />
        <div ref={mark} aria-hidden className="pointer-events-none absolute h-16 w-16 rounded-xl border-2 border-[#1e40ff] opacity-0" />
        {/* What it is so far, riding just above the part. */}
        <div ref={chip} className="pointer-events-none absolute top-0 left-0 opacity-0 transition-opacity duration-150" style={{ willChange: "transform" }}>
          {says && <span translate="no" className="block rounded-full border border-[#1e40ff] bg-black/75 px-3 py-1 text-sm font-semibold whitespace-nowrap text-white tabular-nums shadow-lg backdrop-blur">{says}</span>}
        </div>
        {torch && (
          <button
            type="button"
            aria-pressed={lit}
            aria-label={lit ? "Turn the light off" : "Turn the light on"}
            title={lit ? "Turn the light off" : "Turn the light on"}
            onClick={() => {
              const on = !lit;
              setLit(on);
              void setTorch(torch, on).then((ok) => !ok && setLit(!on));
            }}
            className={`press absolute top-2 right-2 flex h-11 w-11 items-center justify-center rounded-full border backdrop-blur active:scale-[0.97] ${lit ? "border-amber-200 bg-amber-300 text-amber-950" : "border-white/30 bg-black/60 text-white"}`}
          >
            <Icon name="bolt" className="h-5 w-5" />
          </button>
        )}
        {hint && <Status pulse={hint.pulse}>{hint.text}</Status>}
      </div>

      {found && reading ? (
        <ScanAnswer
          key={found.photo.length}
          reading={reading}
          photo={found.photo}
          items={items}
          categories={categories}
          locations={locations}
          pick={pick}
          looking={found.looking}
          size={found.size}
          parts={bom?.show(found.photo, { teeth: reading.must.teeth?.[0] ?? null, folded: found.parts === "after" && fitItems(reading, items, categories).items.length > 0, onPick: (part) => kept?.picked({ part }) })}
          partsFirst={found.parts === "first"}
          onAnswer={say}
          onUnknown={(field) => say(field, null)}
          onAdd={canAdd ? (d) => void addNew(d) : undefined}
          onNone={canAdd ? () => none(reading) : undefined}
          onTaken={(item) => {
            onTook?.();
            kept?.picked({ item: item.id });
            // One after another (Unpack, the Pit): the camera looks for the next one.
            if (pick?.one) again();
          }}
          onOpenItem={open}
          onAgain={again}
          onDone={onClose}
        />
      ) : coded ? (
        <ScanFound
          title={coded.title}
          note={coded.note}
          photo={null}
          items={coded.ids.flatMap((id) => items.find((i) => i.id === id) ?? [])}
          categories={categories}
          locations={locations}
          pick={pick}
          shelf={items}
          onTaken={pick?.one ? () => again() : undefined}
          onOpenItem={open}
          onAgain={again}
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
          <button
            type="button"
            className="btn-primary min-h-12 w-full text-lg active:scale-[0.98]"
            disabled={!!camError || waiting}
            onClick={() => {
              const known = readingOf(teeth.current, categories);
              const send = freeze();
              if (send) void lookUp(send, known);
            }}
            {...costHint(CALL_COSTS.gemini, CALL_COSTS.lens)}
          >
            📷 Capture
          </button>
        )
      )}
      {bom && !results && !found && !coded && (
        <p className="flex items-center justify-center gap-4 text-sm">
          <span className="text-muted">Print the mat</span>
          {["A4", "A3"].map((size) => (
            <a key={size} href={`/scan/mat-${size}.pdf`} target="_blank" rel="noreferrer" translate="no" className="press flex min-h-9 items-center font-semibold text-accent underline">
              {size}
            </a>
          ))}
        </p>
      )}
      {saving && <p className="animate-pulse text-sm text-muted">Saving the photo…</p>}
      {/* No how-to text under Capture (Harel, 2026-11-12); only a camera problem shows. */}
      {camError && <p className="text-sm text-bad">{camError}</p>}
    </div>
  );
}

function Status({ children, pulse = false }: { children: React.ReactNode; pulse?: boolean }) {
  return (
    <p role="status" className={`absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/75 px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap text-white backdrop-blur ${pulse ? "animate-pulse" : ""}`}>
      {children}
    </p>
  );
}

const MAT_SAYS: Partial<Record<MatHint, string>> = {
  half: "Show the whole mat",
  empty: "Put one part on the mat",
  colour: "Print the mat in colour",
  shiny: "Turn the part a little, it shines",
  cutoff: "Keep the whole part on the mat",
};
const tenth = (x: number) => Math.round(x * 10) / 10;
const hundredth = (x: number) => Math.round(x * 100) / 100;
const ms = () => performance.now();
