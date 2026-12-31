"use client";

import { CALL_COSTS, costHint } from "@/config/callCosts";
import { useEffect, useRef, useState } from "react";
import { useCan } from "@/components/shell/ModeContext";
import { useHelpTopic } from "@/components/tutorials/helpTopic";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { getCategory } from "@/lib/inventory/categories";
import { spotsOf } from "@/lib/inventory/places";
import type { Offer } from "@/lib/inventory/productGroups";
import { read } from "@/lib/reads";
import type { Recognized } from "@/lib/recognize/answer";
import { BORE_COUNTS, boreLikes } from "@/lib/recognize/bore";
import { categoryOf, kindOf } from "@/lib/recognize/kind";
import { judge, sureness, type Look, type Shelf } from "@/lib/recognize/looks";
import { answer, fitItems, unanswer, type Reading } from "@/lib/recognize/match";
import { madeLikelier, type PartHit, type PartVerdict } from "@/lib/recognize/parts";
import type { QuickLook } from "@/lib/recognize/quick";
import { countable, ELSE, isToothed, maybeToothed, nextMove, readingOf, surelyThis, withAi, type Clock, type KindGuess, type Senses } from "@/lib/recognize/reading";
import type { Box } from "@/lib/recognize/find";
import { shelfMatches } from "@/lib/recognize/shelf";
import { ringIn, settle, type Ring } from "@/lib/recognize/tips";
import { codeIn } from "@/lib/stickers/code";
import { bestOffer, searchStores } from "../AddBox";
import { useInventoryPopup } from "../InventoryPopup";
import type { Draft } from "../ItemForm";
import { uploadPhoto } from "../photo";
import type { InvCategory, Item, Location } from "../types";
import { focusOn, openCamera, setTorch, torchOf } from "./camera";
import { readCodes } from "./codes";
import { startCounter, type Count, type Counter } from "./counter";
import { holdEye } from "@/components/scan/busy";
import { eyeState, onEye, openEye, restEye, type EyeState } from "./eye";
import { grayOf, jpegOf, ringBox, ringCrop, shrink } from "./frame";
import { startHud, type Hud } from "./hud";
import { leanOf } from "./lean";
import { ScanAnswer } from "./ScanAnswer";
import { ScanFound, type ScanPick } from "./ScanFound";
import { mergeOffers, ScanResults, type LiveSpec, type Pending } from "./ScanResults";
import { learn, openShelf } from "./shelfLooks";
import { startSight, type AlsoLook, type Sight } from "./sight";
import { STEADY_SIZE, steadyWatch } from "./steady";

// The camera of Scan (plan/item-recognition.md), used by Inventory's Scan, lending's picking and the Scan
// beside the search. A barcode or SKU goes to whoever opened it; a QR code of ours opens what it's on.
// Anything else it works out by itself (Harel, 2026-12-28: "it should count the teeth and give the correct by
// name suggestion, since not all parts have an image"): the eye says what kind of part it is
// (lib/recognize/kind.ts), a toothed one gets its teeth counted (counter.ts), and our items are held against
// that by name and specs (match.ts); how alike their pictures look only sorts them. When to open what
// is lib/recognize/reading.ts, the window ScanAnswer. The AI is asked only when that leaves a question.
// What's taken from a scan teaches the eye. Capture stays for what the shelf doesn't have. The scanner's
// light is hud.ts.
// On laptops too, with their own camera (Harel, 2026-12-27): it faces you, so its picture is mirrored.

const FRAMES = 8; // live counts voted on
const LIVE_MIN_MS = 60; // live counts run back to back, but not faster than this
const SEND_SIZE = 704;
const PHOTO_SIZE = 1200;
const LOOK_EVERY_MS = 180; // how often the picture is checked for being still
const BARE_MS = 3000; // nothing found in front of the camera this long: the AI may see what it is
const LOOK_GAP_MS = 2500; // between two questions to the AI by itself
const MAX_LOOKS = 5; // by itself, until Scan again: a camera left open doesn't spend the day's answers
const LOCK_ON_MS = 200; // the lock closing on the part, before the window
const PARTS_WAIT_MS = 2500; // for the robots' shapes to arrive; the window then fills in when they do
const EYE_WAIT_MS = 1200; // a count that fits both gears and sprockets waits this long for the eye to say which
const MOVED = 0.12; // of its own size: further than a hand shakes
const SAME_CODE_MS = 3000; // after Scan again, the code still in view waits this long; a barcode has to be out of view for it

// The BOM's parts, looked for beside the items (components/scan/useRobotParts.tsx).
export type BomFinder = AlsoLook & {
  verdict: () => PartVerdict;
  ready: () => boolean; // its shapes have arrived
  forget: (wrong?: boolean) => void; // another part comes; `wrong`: what was picked wasn't it
  // What it found, or could look for. `teeth`: counted; `folded`: ours fit already, so it's a line to open.
  show: (photo: string, known: { teeth: string | null; folded: boolean }) => React.ReactNode;
};

type Results = { photo: string | null; live: LiveSpec | null; spec: Pending<Recognized>; stores: Offer[]; web: Pending<Offer[]>; shelf: Item[] };
// `ids`: the items a code stands for, read from the page's list so a Take shows at once.
type Coded = { title: string; note?: string; ids: string[] };
type Found = { base: Reading; said: { field: string; value: string | null }[]; sure: string | null; photo: string; looking: boolean; parts: "first" | "after" };

// Copied at every start, never handed out itself: a new scan must not begin with what the last one saw.
type Times = { since: number; toothed: number; // since when it has looked like something with teeth
   still: number; // since when it has lain still
   count: number; countSince: number; key: string; keySince: number; looks: number; alone: number };
const FRESH_CLOCK: Readonly<Times> = Object.freeze({ since: 0, toothed: 0, still: 0, count: 0, countSince: 0, key: "", keySince: 0, looks: 0, alone: 0 });
const FRESH_SENSES: Readonly<Senses> = Object.freeze({ kinds: [], group: null, firm: false, teeth: null, ring: 0, like: {} });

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
  const hud = useRef<Hud | null>(null);
  const shelf = useRef<Shelf | null>(null);
  const counter = useRef<Counter | null>(null);
  const [eye, setEye] = useState<EyeState>(eyeState);
  const photo = useRef<HTMLCanvasElement | null>(null);
  const upload = useRef<Promise<{ key: string; preview: string } | null> | null>(null);
  const taught = useRef<{ looks: Look[] | null; ids: Set<string> }>({ looks: null, ids: new Set() });
  const [saving, setSaving] = useState(false);
  // A camera that faces you is shown mirrored, so a part moves the way your hand does. Only the
  // picture on screen: what is read and photographed stays as it is.
  const [mirror, setMirror] = useState(false);
  const mirrored = useRef(false);
  // The torch: its track when the phone lets the page switch it (null: no button), and whether it's lit.
  const [torch, setTorchTrack] = useState<MediaStreamTrack | null>(null);
  const [lit, setLit] = useState(false);
  const canLook = useCan("work"); // the AI's free answers are for the teams (the route checks too)

  // What it knows so far, and for how long it has.
  const senses = useRef<Senses>({ ...FRESH_SENSES });
  const clock = useRef<Times>({ ...FRESH_CLOCK });
  const bareSince = useRef(0); // when the camera last had nothing in front of it, or 0
  const counts = useRef<(Count | null)[]>([]);
  const face = useRef<{ rgba: Uint8ClampedArray; size: number; ring: Ring; teeth: number; confidence: number } | null>(null); // the clearest counted picture
  const locking = useRef(false);
  const lay = useRef<Box | null>(null); // where it was when it last came to rest
  const surest = useRef<string | null>(null); // what the last look was surely: an item's id, or "made"
  // The same, on screen: what the chip above the part says, and the likeliest items under it.
  const [says, setSays] = useState("");
  const saysRef = useRef("");
  const [flat, setFlat] = useState(false);
  const [guess, setGuess] = useState<{ ids: string[]; sure: number } | null>(null);

  const run = useRef(0); // the current capture; answers from an older one are dropped
  const [results, setResults] = useState<Results | null>(null);
  const [coded, setCoded] = useState<Coded | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [looking, setLooking] = useState<"no" | "yes" | "unsure" | "off">("no");
  const [watch] = useState(steadyWatch);
  const asks = useRef({ busy: false, n: 0, at: 0 });
  const lastCode = useRef({ code: "", at: 0, busy: false });
  const seenCodes = useRef(new Map<string, number>()); // each code → when it was last in view
  const latest = useRef<{ code: (code: string) => void; still: (now: number) => void; looked: (frames: Float32Array[]) => void; other: (gone: boolean) => void; counted: () => void }>({ code() {}, still() {}, looked() {}, other() {}, counted() {} });
  const finder = useRef(bom);
  const closed = useRef(false);

  // The camera, a barcode reader on it (codes.ts), the part followed and looked at (sight.ts), its teeth
  // counted back to back in a worker, and the light over it drawn every frame.
  useEffect(() => {
    let cancelled = false;
    closed.current = false;
    const letGo = holdEye(); // the background reading of shapes waits meanwhile
    let stream: MediaStream | null = null;
    let stillTimer = 0;
    let frame = 0;
    const work = document.createElement("canvas");
    counter.current = startCounter();
    openEye();
    const offEye = onEye(setEye);
    const paint = (time: number) => {
      if (cancelled) return;
      const v = video.current;
      if (v?.videoWidth && hud.current && sight.current && v.clientWidth) {
        const h = hud.current;
        if (!v.paused) {
          if (senses.current.teeth) h.lock();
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
        if (v && !v.paused && v.videoWidth) {
          const crop = ringCrop(v, counter.current!.size, work, partSquare(v, sight.current));
          const c = crop ? await counter.current!.count(crop.rgba, crop.size) : null;
          if (cancelled) return;
          counts.current = [...counts.current, c].slice(-FRAMES);
          if (c?.teeth && c.round && crop && (face.current?.teeth !== c.teeth || c.confidence >= face.current.confidence)) face.current = { ...crop, ring: ringIn(c.round, crop.size), teeth: c.teeth, confidence: c.confidence };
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
      sight.current = startSight(v, () => shelf.current, (frames) => latest.current.looked(frames), (gone) => latest.current.other(gone), {
        // Only for what may be a robot's part: a gear, wheel, belt or chain is looked at faster without. A slow
        // device first sees what kind it is.
        cut: (video, view) => {
          const s = senses.current;
          return s.teeth || isToothed(s) || s.group === "wheel" || s.group === "belt" || s.group === "chain" || (slowEye() && !clock.current.looks) ? null : (finder.current?.cut(video, view) ?? null);
        },
        take: (looks) => finder.current?.take(looks),
      });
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
      offEye();
      restEye();
    };
  }, []);

  // The shelf's looks, once a scan: the list on the page changes with every save.
  const first = useRef({ items, share: canLook });
  useEffect(() => {
    first.current = { items, share: canLook };
  });
  useEffect(() => {
    if (!waiting) void openShelf({ ...first.current, give: (s) => (shelf.current = s), quiet: () => video.current?.paused ?? true });
  }, [waiting]);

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
  const freeze = () => {
    const v = video.current;
    if (!v?.videoWidth) return null;
    const send = shrink(v, SEND_SIZE);
    photo.current = shrink(v, PHOTO_SIZE);
    taught.current = { looks: sight.current?.looks() ?? null, ids: new Set() };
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

  // After each look of the eye: what kind it is, and which pictures it's like.
  // The BOM's parts it's like. The bought ones are items of ours: those go into the one list, held to what was read
  // off the part like any other, and their 3D shape stands in for a picture they may not have.
  const partsNow = () => {
    const v = finder.current?.verdict() ?? { best: [], sure: false };
    const ours = new Set(items.map((i) => i.id));
    const isOurs = (h?: PartHit) => !!h?.itemId && ours.has(h.itemId);
    return { made: v.best.filter((h) => !isOurs(h)), bought: v.best.filter(isOurs), sure: v.sure ? (isOurs(v.best[0]) ? v.best[0].itemId : "made") : null };
  };

  // The part is gone, or another one is shown: nothing seen or timed for the last one may speak for this one
  // (a bench looked at for five seconds made the gear after it open uncounted).
  const other = (gone: boolean) => {
    if (!idle()) return;
    finder.current?.forget();
    surest.current = null;
    setGuess(null);
    if (gone) {
      // The outline comes and goes; the teeth are counted without it.
      Object.assign(senses.current, { made: false, like: {} });
      clock.current.alone = 0;
      return;
    }
    senses.current = { ...FRESH_SENSES };
    clock.current = { ...FRESH_CLOCK };
    counts.current = [];
    face.current = null;
    setFlat(false);
    show("");
  };

  // A tap says which object (Harel, 2026-12-28): everything starts over with that one, and the lens goes there.
  const tapped = (e: React.MouseEvent<HTMLVideoElement>) => {
    const v = e.currentTarget;
    if (!idle() || !sight.current) return;
    const r = v.getBoundingClientRect();
    const [x, y] = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
    const at = { x: mirror ? 1 - x : x, y };
    sight.current.aimAt(at);
    other(false);
    setLooking("no");
    focusOn(v.srcObject as MediaStream | null, at);
    if (!mark.current) return;
    Object.assign(mark.current.style, { left: `${x * 100}%`, top: `${y * 100}%` });
    mark.current.animate([{ opacity: 0, transform: "translate(-50%, -50%) scale(1.4)" }, { opacity: 1, transform: "translate(-50%, -50%) scale(1)", offset: 0.25 }, { opacity: 1, transform: "translate(-50%, -50%) scale(1)", offset: 0.7 }, { opacity: 0, transform: "translate(-50%, -50%) scale(1)" }], { duration: 700, easing: "ease-out" });
  };

  const looked = (frames: Float32Array[]) => {
    if (!idle()) return;
    const now = ms();
    const t = clock.current;
    const s = senses.current;
    Object.assign(s, kindsOf(sight.current?.recent() ?? []));
    s.maybe = maybeToothed(s, categories);
    const verdict = shelf.current ? judge(shelf.current.ids, frames) : { best: [], alone: false };
    s.like = Object.fromEntries(verdict.best.map((m) => [m.itemId, m.score]));
    const parts = partsNow();
    for (const h of parts.bought) s.like[h.itemId!] = Math.max(s.like[h.itemId!] ?? 0, h.score);
    s.made = parts.made.length > 0;
    const key = `${s.kinds[0]?.category ?? ""}/${s.kinds[0]?.type ?? ""}`;
    if (key !== t.key) Object.assign(t, { key, keySince: now });
    t.looks++;
    const reading = readingOf(s, categories);
    const fit = fitItems(reading, items, categories);
    const fits = [...fit.items, ...fit.partly];
    const top = verdict.best[0]?.itemId ?? "";
    // Something that may have teeth is never one of ours before they're counted.
    const known = reading.categories.length > 0 || Object.keys(reading.must).length > 0;
    const byShape = !!parts.sure && !s.maybe && (parts.sure === "made" ? !isToothed(s) : fits.some((i) => i.id === parts.sure));
    const byPicture = verdict.alone && !s.maybe && surelyThis(top, known ? fits : items, (id) => shelf.current!.ids.includes(id), categories) && !(parts.made[0]?.score > verdict.best[0].score);
    const one = byShape ? parts.sure : byPicture ? top : null;
    t.alone = !one ? 0 : one === surest.current ? t.alone + 1 : 1;
    surest.current = one;
    // The likeliest that fit, live under the part.
    const near = fits.filter((i) => s.like[i.id]).slice(0, 3).map((i) => i.id);
    const sure = Math.round(sureness(verdict) * 20) / 20;
    // It may have teeth and they aren't counted yet: no name until they are.
    const waiting = !s.teeth && (isToothed(s) || (s.kinds.length > 0 && countable(s, categories)));
    const likelierMade = madeLikelier(parts.made[0]?.score, s.like[near[0]] ?? 0); // a robot's part, which the window shows
    setGuess((g) => (waiting || likelierMade || !near.length ? null : g && g.sure === sure && g.ids.join() === near.join() ? g : { ids: near, sure }));
    think(now);
  };

  // After each count of its teeth.
  const counted = () => {
    if (!idle()) return;
    const now = ms();
    const t = clock.current;
    const s = senses.current;
    // The older counter takes a plate's holes for teeth, so it waits for the eye to say it's something with teeth at
    // all. Our own network is believed at once.
    const net = counts.current.some((c) => c?.round);
    if (!net && !s.kinds.length && !t.looks && eyeComes()) return think(now);
    const can = countable(s, categories, net);
    s.teeth = can ? settle(counts.current) : null;
    const rings = counts.current.map((c) => c?.ring ?? 0);
    s.ring = can && rings.length >= 3 ? rings.reduce((a, b) => a + b, 0) / rings.length : 0;
    if ((s.teeth ?? 0) !== t.count) {
      Object.assign(t, { count: s.teeth ?? 0, countSince: now });
      setGuess(null); // named before the count: the next look says which fit it
    }
    think(now);
  };

  // A bare bench is like some picture or other too: without an outline that says nothing.
  const inView = () => !!sight.current?.view.box;
  const liked = () => !!senses.current.made || Object.keys(senses.current.like).length > 0;
  const think = (now: number) => {
    const t = clock.current;
    const s = senses.current;
    const something = !!s.teeth || inView() || (!sight.current?.outlines() && liked());
    if (!something) {
      clock.current = { ...FRESH_CLOCK };
      bareSince.current ||= now;
      show("");
      return setFlat(false);
    }
    bareSince.current = 0;
    t.since ||= now;
    t.toothed = isToothed(s) || s.maybe ? t.toothed || now : 0;
    const box = sight.current?.view.box ?? null;
    if (!t.still || (box && !(lay.current && lies(lay.current, box)))) {
      t.still = now;
      lay.current = box && { ...box };
    }
    const time: Clock = { held: now - t.still, seen: now - t.since, toothed: t.toothed ? now - t.toothed : 0, counted: t.count ? now - t.countSince : 0, guess: t.key ? now - t.keySince : 0, looks: t.looks, alone: t.alone };
    const toothed = isToothed(s);
    const [likely] = s.kinds;
    const cat = s.firm || s.group === "wheel" ? getCategory(categories, s.group === "wheel" ? "wheels" : likely.category) : undefined;
    show([s.teeth ? `${s.teeth}T` : "", (s.teeth || cat) && [s.firm ? likely?.type : "", cat?.noun || cat?.label].filter(Boolean).join(" ")].filter(Boolean).join(" "));
    const move = nextMove(s, time, slowEye());
    // Ours with that many teeth are of two kinds, and the eye is about to say which.
    if (move === "open" && s.teeth && !t.looks && eyeComes() && time.counted < EYE_WAIT_MS && new Set(fitItems(readingOf(s, categories), items, categories).items.map((i) => i.category)).size > 1) return;
    // The robots' shapes are still on their way: it may be one of those.
    if (move === "open" && !toothed && time.seen < PARTS_WAIT_MS && finder.current && !finder.current.ready()) return;
    setFlat(move === "flat" || (toothed && !s.teeth && time.toothed > 1100));
    if (move === "sure") return lockOn(surest.current === "made" ? null : surest.current);
    if (move === "open") lockOn(null);
  };
  const show = (text: string) => {
    if (saysRef.current === text) return;
    saysRef.current = text;
    setSays(text);
  };

  // The lock closes on the part, then the window opens with what it is.
  const lockOn = (sure: string | null) => {
    const v = video.current;
    if (!v || locking.current || waiting) return;
    const parts = partsNow();
    const base = readingOf({ ...senses.current, lean: leanOf(v, sight.current, senses.current, items, categories) }, categories);
    // Counted: the bore tells ours with that many teeth apart (lib/recognize/bore.ts).
    const f = face.current;
    if (f && f.teeth === senses.current.teeth) {
      base.like = { ...base.like };
      for (const [id, fits] of Object.entries(boreLikes(f, f.teeth, items, categories))) base.like[id] = (base.like[id] ?? 0) + BORE_COUNTS * fits;
    }
    const fit = fitItems(base, items, categories);
    // Nothing known about it and nothing like it: keep looking.
    if (!sure && !base.categories.length && !Object.keys(base.must).length && !fit.items.length && !parts.made.length) return;
    const send = freeze();
    if (!send) return;
    locking.current = true;
    const id = ++run.current;
    hud.current?.lock();
    navigator.vibrate?.(25);
    setLooking("no");
    const a = asks.current;
    const madeOne = parts.sure === "made";
    // The robots' parts before the items, or folded under them.
    const likest = Math.max(0, ...fit.items.map((i) => senses.current.like[i.id] ?? 0));
    const madeFirst = madeOne || (madeLikelier(parts.made[0]?.score, likest) && !(parts.bought[0]?.score > parts.made[0].score) && !base.categories.length && !base.must.teeth);
    const ask = !sure && !madeOne && canLook && a.n < MAX_LOOKS && !a.busy && fit.items.length !== 1;
    window.setTimeout(() => {
      if (run.current !== id) return;
      setFound({ base, said: [], sure, photo: send.toDataURL("image/jpeg", 0.7), looking: ask, parts: !sure && madeFirst ? "first" : "after" });
      if (ask) void askAi(send, base);
    }, LOCK_ON_MS);
  };

  // Held still and the device has nothing to say: the AI is asked while the camera keeps running, so a
  // code read meanwhile still wins.
  const small = useRef<HTMLCanvasElement | null>(null);
  const still = (now: number) => {
    const v = video.current;
    if (!v?.videoWidth || !idle() || waiting) return;
    small.current ??= document.createElement("canvas");
    small.current.width = small.current.height = STEADY_SIZE;
    small.current.getContext("2d", { willReadFrequently: true })!.drawImage(v, 0, 0, STEADY_SIZE, STEADY_SIZE);
    const worth = watch.push(grayOf(small.current));
    const a = asks.current;
    if (!worth || a.busy || !canLook || a.n >= MAX_LOOKS || now - a.at < LOOK_GAP_MS) return;
    const s = senses.current;
    if (isToothed(s) || (liked() && (inView() || !sight.current?.outlines())) || (finder.current && !finder.current.ready()) || s.group === "wheel") return; // it opens by itself
    if (eyeState().kind === "ready" && shelf.current?.size) {
      if (sight.current?.outlines() && !inView()) {
        if (!bareSince.current || now - bareSince.current < BARE_MS) return; // nothing there, or a part it can't make out
      } else if (clock.current.looks < (slowEye() ? 1 : 4)) return;
    }
    const send = shrink(v, SEND_SIZE);
    if (!send) return;
    watch.asked();
    setLooking("yes");
    void askAi(send, null);
  };

  // What it is, what's printed on it and which of ours it could be, from the AI: joined to what the device
  // read, and held to the same rules (reading.ts).
  const askAi = async (send: HTMLCanvasElement, base: Reading | null) => {
    const a = asks.current;
    const id = ++run.current;
    a.busy = true;
    a.n++;
    let look: QuickLook | null = null;
    let refused = false;
    try {
      const res = await fetch("/api/inventory/recognize", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ image: jpegOf(send), teeth: senses.current.teeth, quick: true }) });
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
    if (base) return setFound((f) => f && { ...f, looking: false, base: look ? withAi(f.base, look, categories) : f.base });
    if (!look || (!look.itemIds.length && !look.category)) return setLooking(refused ? "off" : "unsure");
    if (!idle()) return;
    const joined = withAi(readingOf(senses.current, categories), look, categories);
    if (!fitItems(joined, items, categories).items.length && !Object.keys(joined.must).length) return setLooking("unsure");
    freeze();
    setLooking("no");
    setFound({ base: joined, said: [], sure: null, photo: send.toDataURL("image/jpeg", 0.7), looking: false, parts: "after" });
  };

  // ---- Capture: looked up on the web ----

  // The AI's specs, the web search and (once the AI names a product) the stores, all at once; each
  // fills its part of the results as it answers.
  const lookUp = async (send: HTMLCanvasElement, known: Reading | null) => {
    const id = ++run.current;
    const teeth = Number(known?.must.teeth?.[0]) || (known ? null : senses.current.teeth); // one they took off stays off
    const live: LiveSpec | null = teeth ? { teeth, bore: null } : null;
    const near = known ? fitItems(known, items, categories).items.slice(0, 6) : [];
    setLooking("no");
    setResults({ photo: send.toDataURL("image/jpeg", 0.7), live, spec: { loading: true, value: null }, stores: [], web: { loading: true, value: null }, shelf: near });
    void searchWeb(id, send);
    try {
      const res = await fetch("/api/inventory/recognize", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ image: jpegOf(send), teeth }) });
      const body = (await res.json().catch(() => ({ error: `The server answered ${res.status}.` }))) as { result?: Recognized; error?: string };
      if (run.current !== id) return;
      if (!res.ok || !body.result) throw new Error(body.error ?? `The server answered ${res.status}.`);
      const r = body.result;
      setResults((s) => s && { ...s, spec: { loading: false, value: r }, shelf: shelfFor(r, near) });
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
    const teeth = r.specs.teeth;
    const bySpec = r.categoryId && teeth ? fitItems({ categories: [r.categoryId], must: { teeth: [teeth] }, lean: {}, text: "", like: senses.current.like }, items, categories).items : near;
    return [...new Set([...byAi, ...bySpec])].slice(0, 8);
  };

  useEffect(() => {
    latest.current = { code: (code) => void readCode(code), still, looked, other, counted };
    finder.current = bom;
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
    setGuess(null);
    setFlat(false);
    show("");
    asks.current = { busy: false, n: 0, at: ms() };
    lastCode.current.at = ms();
    senses.current = { ...FRESH_SENSES };
    clock.current = { ...FRESH_CLOCK };
    counts.current = [];
    face.current = null;
    surest.current = null;
    watch.reset();
    sight.current?.forget();
    finder.current?.forget();
    hud.current?.look();
    void video.current?.play();
  };

  // None of the items it showed: the same photo looked up on the web, to add it.
  const none = (known: Reading) => {
    const send = photo.current && shrink(photo.current, SEND_SIZE);
    if (!send) return;
    finder.current?.forget(true);
    setFound(null);
    void lookUp(send, known);
  };
  // Taken as this item: the eye knows it by this look too from now on.
  const teach = (item: Item) => {
    onTook?.();
    const t = taught.current;
    if (!found || !t.looks || t.ids.has(item.id) || !canLook) return;
    t.ids.add(item.id);
    learn(item.id, t.looks);
  };
  const guesses = guess?.ids.flatMap((id) => items.find((i) => i.id === id) ?? []) ?? [];
  const open = (m: Item) => {
    onClose();
    openItem(m.id, m);
  };
  const reading = found && found.said.reduce((r, a) => (a.value === null ? unanswer(r, a.field) : answer(r, a.field, a.value)), found.base);
  const say = (field: string, value: string | null) => setFound((f) => f && { ...f, sure: null, said: [...f.said.filter((a) => a.field !== field), { field, value }] });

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
        {/* What it's leaning to: a tap says it's that one. */}
        {guesses.length > 0 && !flat && (
          <div className="absolute inset-x-2 bottom-2 flex justify-center gap-1.5">
            {guesses.map((i, n) => (
              <button
                key={i.id}
                type="button"
                onClick={() => lockOn(i.id)}
                className={`relative flex min-h-11 min-w-0 items-center gap-2 overflow-hidden rounded-lg border bg-black/70 py-1 pr-2.5 pl-1 text-left text-sm font-semibold backdrop-blur active:scale-[0.97] ${n ? "hidden border-white/20 text-white/75 sm:flex" : "border-[#1e40ff] text-white"}`}
              >
                {i.thumbUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
                  <img src={i.thumbUrl} alt="" className="h-9 w-9 shrink-0 rounded bg-white object-contain p-0.5" />
                )}
                <span dir="auto" translate="no" className="truncate">{i.name}</span>
                {n === 0 && <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-[#1e40ff] transition-transform duration-200" style={{ transform: `scaleX(${guess!.sure})` }} />}
              </button>
            ))}
          </div>
        )}
        {flat ? (
          <Status>Hold it flat to the camera</Status>
        ) : eye.kind === "loading" && eye.share > 0 && eye.share < 1 && !guesses.length && looking === "no" ? (
          <Status>{`Getting the scanner ready, ${Math.round(eye.share * 100)}%`}</Status>
        ) : (
          looking !== "no" && !says && !guesses.length && <Status pulse={looking === "yes"}>{looking === "yes" ? "Looking…" : looking === "unsure" ? "Not sure. Tap the part or move closer" : "Can't recognize parts right now"}</Status>
        )}
      </div>

      {found && reading ? (
        <ScanAnswer
          key={found.photo.length}
          reading={reading}
          sure={found.sure}
          photo={found.photo}
          items={items}
          categories={categories}
          locations={locations}
          pick={pick}
          looking={found.looking}
          parts={bom?.show(found.photo, { teeth: reading.must.teeth?.[0] ?? null, folded: found.parts === "after" && (!!found.sure || fitItems(reading, items, categories).items.length > 0) })}
          partsFirst={found.parts === "first"}
          onAnswer={say}
          onUnknown={(field) => say(field, null)}
          onAdd={canAdd ? (d) => void addNew(d) : undefined}
          onNone={canAdd ? () => none(reading) : undefined}
          onTaken={(item) => {
            teach(item);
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
              const known = readingOf(senses.current, categories);
              const send = freeze();
              if (send) void lookUp(send, known);
            }}
            {...costHint(CALL_COSTS.gemini, CALL_COSTS.lens)}
          >
            📷 Capture
          </button>
        )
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

// The eye's kinds as our categories.
function kindsOf(looks: Look[]): Pick<Senses, "kinds" | "group" | "firm"> {
  const say = kindOf(looks);
  const kinds: KindGuess[] = say.next.map(({ kind, p }) => {
    const c = categoryOf(kind);
    return { category: c?.category ?? ELSE, type: c?.type, p };
  });
  return { kinds, group: say.group, firm: !!say.kind };
}

// Round the part that was found, or the middle of the picture.
function partSquare(v: HTMLVideoElement, sight: Sight | null) {
  if (!sight?.view.box) return ringBox(v.videoWidth, v.videoHeight);
  const s = sight.square();
  return { sx: s.x, sy: s.y, side: s.side };
}
// Still where it was, for all a hand shakes.
const lies = (a: Box, b: Box) => {
  const far = MOVED * Math.max(a.w, a.h);
  return Math.abs(a.x + a.w / 2 - b.x - b.w / 2) < far && Math.abs(a.y + a.h / 2 - b.y - b.h / 2) < far && Math.abs(Math.max(a.w, a.h) - Math.max(b.w, b.h)) < 2 * far;
};
const eyeComes = () => ["ready", "loading"].includes(eyeState().kind);
// A device with no graphics chip for it looks about once a second: fewer looks have to do.
const slowEye = () => {
  const e = eyeState();
  return e.kind === "ready" && e.chip === "cpu";
};
const ms = () => performance.now();
