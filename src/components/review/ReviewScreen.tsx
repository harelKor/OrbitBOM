"use client";

import { CALL_COSTS, costHint } from "@/config/callCosts";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { anchorKindName, type Anchor } from "@/lib/reviews/anchor";
import { systemOfPart } from "@/lib/reviews/partSystem";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import type { HiddenParts, MeasureInfo, PageMenu, SceneTools, ViewerModel, ViewerMode } from "@/components/dashboard/ModelCanvas";
import { AddCommentDialog, CommentBubble, CommentContext, CommentRow, CommentWindow, useStickyList, type CommentTarget, type ReplyAttach } from "@/components/review/Comments";
import { inStateFilter, isActive, statusOf, type StateFilter } from "@/lib/reviews/status";
import { StateFilterMenu } from "@/components/review/CommentFilters";
import { DesignReviewButton, ReviewFilterMenu } from "@/components/review/DesignReviews";
import type { DesignReview } from "@/lib/reviews/designReviews";
import { MeetingCard, PresentButton, useMeeting, type MeetingStore } from "@/components/review/Meeting";
import { enterFullScreen } from "@/components/review/bigScreen";
import { startMeeting } from "@/lib/reviews/meeting";
import { SnipEditor, SnipMe, SnipOverlay, type SnipDraft } from "@/components/review/Snip";
import { ViewerToolbar } from "@/components/review/ViewerToolbar";
import { DesignCheck, type Finding } from "@/components/check/DesignCheck";
import { useCheckRun } from "@/components/check/checkRun";
import { hideOverlap, markFinding, showOverlap } from "@/components/check/showOverlap";
import type { Clash, DesignFinding } from "@/lib/check/types";
import { MeasureBox } from "@/components/viewer/MeasureBox";
import { applyView, captureView, cleanView, hashWithView, viewFromHash, type ViewState } from "@/components/viewer/viewState";
import { Segmented } from "@/components/ui/Segmented";
import type { ModelKind } from "@/components/dashboard/ModelToggle";
import { useArrival, ViewSwitches, type RobotsHere } from "@/components/review/RobotSwitch";
import { sectionOf } from "@/lib/reviews/robots";
import type { ReviewComment } from "@/lib/data/cadReview";
import { toast } from "@/components/ui/Toaster";
import { Icon } from "@/components/ui/Icon";
import { CadCommitWindow } from "@/components/versions/CadCommitWindow";
import { changesBySystem, diffVersions, idsSince, isOld, OLD, plainKey, type SystemChanges, type VersionChange } from "@/lib/versions/versionDiff";
import { ChangeList, type ShownChange } from "./ChangeList";
import { Presence } from "./Presence";
import type { PageTools } from "./IntegrationBoard";
import { buildVersion, useVersionModel, VersionContext, type Entry, type LitVersion, type VersionPick, type VersionTarget } from "./versionView";
import { openInOnshape } from "@/lib/onshape/partLink";
import { hashWithLink, linkFromHash, linkText, type VersionLink } from "@/lib/reviews/versionLink";

// Text while the 3D code downloads (seconds on the shop's 4G), not an empty view.
const ModelCanvas = dynamic(() => import("@/components/dashboard/ModelCanvas").then((m) => m.ModelCanvas), {
  ssr: false,
  loading: () => <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted">Loading the 3D view…</div>,
});

export type ReviewPart = { id: string; key: string; name: string; systemId: string | null; onshape?: string };
type Colors = "cad" | "compare";
export type CommentDraft = { body: string; snip: SnipDraft | null };

// Compare: what the BOM's current version changed (free: the version's own change list).
const COMPARE = { shape: "#f59e0b", props: "#38bdf8", added: "#22c55e", same: "#d5d9e1" };
// Version compare (Harel, 2026-11-17): the newer version's changed parts green, the older's yellow,
// the rest grey in both.
const VCOMP = { newer: "#22c55e", older: "#eab308" };
export type Changes = { label: string | null; list: { partId: string | null; change: string; geometry: boolean; name: string }[] };

type V3 = [number, number, number];
// A Prototypes entry's spread view (Harel, 2026-12-20): a point of a moved part, moved by its part's
// shift (mm) to be drawn (sign 1), or back into Onshape's own frame to be saved (-1).
function movePoint(shiftOf: Map<string, V3>, at: V3 | null, key: string | null | undefined, sign: 1 | -1): V3 | null {
  const s = at && key ? shiftOf.get(key) : undefined;
  return at && s ? [at[0] + sign * s[0], at[1] + sign * s[1], at[2] + sign * s[2]] : at;
}
const moveAnchorBy = (shiftOf: Map<string, V3>, a: Anchor | null, sign: 1 | -1): Anchor | null => (a ? { ...a, at: movePoint(shiftOf, a.at, a.key, sign)! } : null);

// CAD's review screen for a system or the whole robot (Harel, 2026-11-08 and 2026-11-09). Wide
// screens: the panel (title, + Add comment, Update system, the tree) on the left, the 3D view
// beside it. Top right: open comments and, for mentors and Edit mode, those waiting for approval.
// Phones (below lg, Harel 2026-11-19): the 3D view fills the screen, with no search bar over it.
// The Versions icon (top left) slides the panel in from the left, with Basepart | Final and the
// Part colours at its top; the "Hidden" box sits under it, + Add comment at the bottom and the
// rotation lock at the bottom left. The "Comments" tab (right) opens the comments over the whole
// view; a tap on their header closes them. The Measure box, the Showing chip and the 3D view's own
// panels stack above + Add comment. A tap on a part picks it; its menu (right-click, or touch and
// hold) has Open part, Add comment here and, on the robot's page, Open system; a double-click
// opens its BOM window. A tap on a comment shows its part.
export function ReviewScreen({
  robotId,
  title,
  back,
  modelUrl,
  builtAt,
  parts,
  comments,
  target,
  me,
  canTick,
  canApprove,
  changes,
  onlySystem = null,
  onIsolate,
  panel,
  top,
  models,
  check,
  canBuild = false,
  compareLast,
  reviews,
  onshapeOf,
  versions,
  openVersion,
  draft = null,
  onDraft,
  robots,
}: {
  robotId: string;
  title: string;
  back?: { label: string; href?: string; onClick?: () => void };
  modelUrl: string;
  builtAt: string | null;
  parts: ReviewPart[];
  comments: ReviewComment[];
  target: CommentTarget;
  me: { id: string; isAdmin: boolean; isMentor: boolean };
  canTick: boolean;
  canApprove: boolean;
  changes?: Changes; // a system's: the Changes colours
  onlySystem?: string | null; // the robot's page with one system isolated: only its parts drawn
  onIsolate?: (systemId: string) => void; // the robot's page: Isolate on each system's comments
  panel: (onFocus: (key: string) => void, openComments: ReviewComment[]) => React.ReactNode;
  // Over the panel's Design check: the whole robot's Integration (Harel, 2026-12-29), which opens a
  // compare or a system's comments on this page.
  top?: (page: PageTools) => React.ReactNode;
  // The Basepart and Final 3D models (Harel, 2026-11-12): which one shows, whether both exist (the
  // toggle), and switching. Comments of both are listed; a tap on one written on the other model
  // switches to it, at its view.
  models?: { kind: ModelKind; both: boolean; onKind: (k: ModelKind) => void };
  // The Design check (plan/design-check.md): the robot's systems, and who may run it and set its limits.
  // `parts`: the whole robot's, also when one system is isolated (a run covers the robot).
  check?: { systems: { id: string; name: string }[]; parts: ReviewPart[]; canCheck: boolean; canManage: boolean };
  canBuild?: boolean; // may build an old version's 3D model from Onshape (CAD Team, Onshape linked)
  // The Changes tab's Compare to last version (Harel, 2026-11-17): the version the model is on now
  // and the one before it, when both can be drawn.
  compareLast?: Pick<Extract<VersionTarget, { mode: "compare" }>, "a" | "b"> | null;
  // The robot's Design Reviews (Harel, 2026-11-18): newest first; `nextVersion` the number Finish's
  // robot version would get; `systems` what Start DR offers; `meeting` and `word`: Present (Meeting.tsx).
  reviews?: { list: DesignReview[]; nextVersion: number; systems: { id: string; name: string }[]; meeting?: MeetingStore; word?: string };
  // The 3D menu's Open in Onshape: a part at the version shown (null: the current one) (Harel, 2026-11-19).
  onshapeOf?: (key: string, systemId: string | null, view: VersionPick | null, kind: ModelKind) => string | null;
  // A comment's version tag: `link` gives what a press does (null: its version is in no tree here),
  // `lit` the version highlighted in the panel (Harel, 2026-12-24).
  versions?: { lit: LitVersion | null; link: (c: ReviewComment) => (() => void) | null; clear: () => void };
  openVersion?: (link: VersionLink) => VersionTarget | null; // the version a link names, when it's still here
  // The comment being written when the model was switched (Basepart | Final is a screen each), and
  // telling the page about it as it changes.
  draft?: CommentDraft | null;
  onDraft?: (d: CommentDraft | null) => void;
  // Robot A | Robot B, once the season's Robot A was uploaded (Harel, 2026-12-29). The list holds the other
  // robot's comments too; a tap on one opens it there. `comments` stay this robot's, and so do the pins.
  robots?: RobotsHere;
}) {
  const kind: ModelKind = models?.kind ?? "final";
  const [model, setModel] = useState<ViewerModel | null | undefined>(builtAt ? undefined : null);
  // The model file couldn't be fetched (offline, a server error): not the same as "not exported
  // yet", which would send the CAD Team to spend Onshape calls on a model that exists.
  const [fetchFailed, setFetchFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [colors, setColors] = useState<Colors>("cad");
  // A version being visited or compared (plan/cad-versions.md): drawn from its kept snapshot.
  const [vt, setVt] = useState<VersionTarget | null>(null);
  const [vAttempt, setVAttempt] = useState(0);
  const vload = useVersionModel(robotId, kind, vt, vAttempt);
  const vReady = vload?.state === "ready" ? vload : null;
  // Visited, but the version before it isn't kept: drawn in its CAD colours, its changes not known.
  const noOlder = vReady?.noOlder ?? null;
  const [vdiff, setVdiff] = useState<{ of: unknown; list: VersionChange[]; systems: SystemChanges[] } | null>(null);
  // Compare's list of what changed (Harel, 2026-12-29): open with each Compare; `change` the part it shows.
  const [listOpen, setListOpen] = useState(true);
  const [change, setChange] = useState<ShownChange | null>(null);
  const [fade, setFade] = useState(0.5);
  const [building, setBuilding] = useState<string | null>(null);
  const buildNow = async (entry: Entry) => {
    setBuilding("Reading Onshape…");
    const r = await buildVersion(robotId, kind, entry, setBuilding);
    setBuilding(null);
    if (!r.ok) return toast(r.error, true);
    toast(`Built (${r.calls} Onshape calls)`);
    setVAttempt((n) => n + 1);
  };
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [tools, setTools] = useState<SceneTools | null>(null);
  const [measured, setMeasured] = useState<MeasureInfo>({ picks: [], rows: [], parts: [] });
  const [isolated, setIsolated] = useState<string[] | null>(null);
  const [adding, setAdding] = useState<{ key: string; name: string | null; systemId: string | null } | null | false>(draft?.body.trim() || draft?.snip ? null : false);
  const [drawer, setDrawer] = useState(() => !!versions?.lit && isPhone()); // open already when a version tag switched the model
  // Snip (Harel, 2026-11-10): the comment window steps aside while a rectangle is dragged over the
  // view, then the drawing window (no flash, Harel 2026-11-10); Confirm brings the comment window
  // back with it.
  const [snipStep, setSnipStep] = useState<"drag" | "draw" | null>(null);
  const [snipDraft, setSnipDraft] = useState<SnipDraft | null>(draft?.snip ?? null);
  // A reply's snip and linked part (Harel, 2026-11-17): the comment window steps aside the same
  // way while the snip is taken or the part is picked in 3D.
  const [snipFor, setSnipFor] = useState<"comment" | "reply">("comment");
  const [replySnip, setReplySnip] = useState<SnipDraft | null>(null);
  const [replyPart, setReplyPart] = useState<{ key: string; name: string | null } | null>(null);
  const [pickingPart, setPickingPart] = useState(false);
  const draftNow = snipFor === "reply" ? replySnip : snipDraft;
  const setDraftNow = snipFor === "reply" ? setReplySnip : setSnipDraft;
  const section = useRef<HTMLElement>(null);
  const takeSnip = (r: { x: number; y: number; w: number; h: number }) => {
    const bg = section.current ? getComputedStyle(section.current).backgroundColor : "#151925";
    const shot = tools?.snapshot(r, bg);
    if (!shot) return setSnipStep(null);
    setDraftNow({ dataUrl: shot.dataUrl, w: shot.w, h: shot.h, strokes: [] });
    setSnipStep("draw");
  };
  const words = useRef(draft?.body ?? ""); // what's written in the comment window so far
  const keepDraft = () => onDraft?.(adding === false ? null : { body: words.current, snip: snipDraft });
  useEffect(keepDraft);
  const closeAdding = () => {
    setAdding(false);
    setSnipDraft(null);
  };
  // A Prototypes entry's spread view (Harel, 2026-12-20): each part's shift in mm. Comments keep
  // their points in Onshape's own frame; they're moved by it to be drawn, and back to be saved.
  const shiftOf = useMemo(() => {
    const out = new Map<string, V3>();
    if (model?.shifts) for (const p of model.placements) {
      const s = model.shifts[p.g ?? 0];
      if (s && !out.has(p.k)) out.set(p.k, [s[0] * 1000, s[1] * 1000, s[2] * 1000]);
    }
    return out;
  }, [model]);
  // + Add comment: the window doesn't block the 3D view (Harel, 2026-11-18), so each new pick while
  // it's open becomes the comment's part and pin (the newest pick's point, S6); the 3D view is
  // kept as it is when the comment is saved.
  const [addingPin, setAddingPin] = useState<[number, number, number] | null>(null);
  const [bubble, setBubble] = useState<string | null>(null); // the 3D comment tag whose popup is open
  // Every face / edge / corner picked, of any parts, while the window is open (Harel, 2026-11-18): the
  // comment is about all of them, and linked to the first one on its part.
  const [addingAnchors, setAddingAnchors] = useState<Anchor[]>([]);
  const [addingBody, setAddingBody] = useState(draft?.body ?? "");
  const [ownWords, setOwnWords] = useState(!!draft); // `addingBody` is the writer's, not a Design check's
  const startAdding = (part: { key: string; name: string | null; systemId: string | null } | null, from?: { body: string; pin: [number, number, number] | null }) => {
    setBubble(null);
    setAddingPin(from ? from.pin : (tools?.pickPoint() ?? null));
    setAddingAnchors(from ? [] : (tools?.pickAnchors() ?? []));
    if (adding === false) {
      setAddingBody(from?.body ?? "");
      setOwnWords(false);
      words.current = from?.body ?? "";
    }
    setAdding(part);
  };
  // Saved in Onshape's own frame: on a Prototypes entry's spread view a standalone prototype is drawn
  // moved (Harel, 2026-12-20), and its comments must still sit on it once the layout changes.
  const addingAt = () =>
    tools
      ? {
          view: captureView(tools, changes ? colors : undefined),
          pin: movePoint(shiftOf, addingPin, adding ? adding.key : null, -1),
          anchor: moveAnchorBy(shiftOf, (adding && addingAnchors.find((a) => a.key === adding.key)) || null, -1),
          anchors: addingAnchors.map((a) => moveAnchorBy(shiftOf, a, -1)!),
        }
      : null;
  const [hidden, setHidden] = useState<HiddenParts | null>(null);
  // null: as the screen suits (folded on a phone, open on wider screens) until toggled.
  // Wide screens: the comments column folds sideways to a thin strip (Harel, 2026-11-11).
  // On a phone the open column covered half the 3D view at load: there it starts folded (CSS, so
  // the server's first render already matches).
  const [sideChoice, setSide] = useState<boolean | null>(null);
  const side = sideChoice ?? true;
  // On a phone the comments cover the whole 3D view: showing a part or a view folds them first.
  const foldOnPhone = useCallback(() => {
    if (isPhone()) setSide(false);
  }, []);
  // The rotation lock (Harel, 2026-11-19): one finger moves parts along their mates instead of
  // turning the view; kept on a new 3D view (a version opened, the other model).
  const [rotLock, setRotLock] = useState(false);
  // The phone's bottom stack, where the 3D view puts its own bottom panels (G2).
  const [stackHost, setStackHost] = useState<HTMLDivElement | null>(null);
  const [topHost, setTopHost] = useState<HTMLDivElement | null>(null); // and its top left column
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 63.98rem)");
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  useEffect(() => {
    tools?.lockRotation(rotLock);
  }, [tools, rotLock]);
  const onRobot = "systems" in target;
  // The screen fills what's left under the top bar, which is two rows on a phone (taller than
  // --topbar-h): measured, and kept on resize. --review-top places the phone's Versions panel.
  const root = useRef<HTMLDivElement>(null);
  // Present: the same page over the whole screen, its panels hidden (Meeting.tsx; Harel, 2026-12-29).
  const presented = reviews?.meeting?.now?.at.reviewId;
  const presenting = !!presented && !!reviews?.list.some((d) => d.id === presented);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    if (presenting) {
      el.style.height = "";
      return el.style.setProperty("--review-top", "0px");
    }
    const fit = () => {
      const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY);
      el.style.height = `${window.innerHeight - top}px`;
      el.style.setProperty("--review-top", `${top}px`);
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [presenting]);

  // Phones (Harel, 2026-11-19): a window sliding up from the bottom (a comment, Add comment) covers
  // the lower part of the 3D view, so the view frames into what it leaves free and slides back
  // when it closes. Turning the phone frames the model again for the new shape.
  useEffect(() => {
    const el = root.current;
    if (!tools || !el) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const sec = section.current?.getBoundingClientRect();
        let bottom = 0;
        if (sec && isPhone())
          for (const d of el.querySelectorAll("dialog[open]")) {
            const r = d.getBoundingClientRect();
            // A sheet: low on the screen and nearly as wide as the view.
            if (r.height && r.top > sec.top + sec.height * 0.25 && r.width > sec.width * 0.7) bottom = Math.max(bottom, Math.round(sec.bottom - r.top));
          }
        tools.setInset(bottom > 0 ? { top: 0, right: 0, bottom, left: 0 } : null);
      });
    };
    const sizes = new ResizeObserver(measure);
    const watch = () => {
      sizes.disconnect();
      el.querySelectorAll("dialog[open]").forEach((d) => sizes.observe(d));
      measure();
    };
    const dialogs = new MutationObserver(watch);
    dialogs.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
    watch();
    let turnTimer = 0;
    const turned = () => {
      clearTimeout(turnTimer);
      turnTimer = window.setTimeout(() => tools.view("fit"), 350); // after the resize settles
    };
    screen.orientation?.addEventListener("change", turned);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(turnTimer);
      sizes.disconnect();
      dialogs.disconnect();
      screen.orientation?.removeEventListener("change", turned);
      tools.setInset(null);
    };
  }, [tools]);

  // Points, edges and faces are picked at all times, like Onshape (Harel, 2026-11-09).
  useEffect(() => {
    tools?.measure("any");
  }, [tools]);

  useEffect(() => {
    if (!builtAt) return;
    let cancelled = false;
    fetch(modelUrl)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { model: ViewerModel | null }) => {
        if (cancelled) return;
        setModel(d?.model ?? null);
        setFetchFailed(false);
      })
      .catch(() => !cancelled && setFetchFailed(true));
    return () => {
      cancelled = true;
    };
  }, [modelUrl, builtAt, attempt]);

  const partByKey = useMemo(() => new Map(parts.map((p) => [p.key, p])), [parts]);
  const checkParts = check?.parts ?? parts;
  const systemsOf = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const p of checkParts) if (p.systemId) m.set(p.key, [...(m.get(p.key) ?? []), p.systemId]);
    return m;
  }, [checkParts]);
  const checkNames = useMemo(() => new Map(checkParts.map((p) => [p.key, p.name])), [checkParts]);
  // A Design check finding: its parts alone in the view (the rest see-through round them), framed.
  // Show on an overlap: the red stays until Isolate ends or changes (Show all, Esc, another Show).
  const overlapKeys = useRef<string[] | null>(null);
  const endOverlap = () => {
    if (tools && overlapKeys.current) hideOverlap(tools, overlapKeys.current);
    overlapKeys.current = null;
  };
  const onIsolatedChange = (keys: string[] | null) => {
    setIsolated(keys);
    const was = overlapKeys.current;
    if (was && (!keys || [...keys].sort().join() !== [...was].sort().join())) endOverlap();
  };
  const showClashOverlap = (c: Clash) => {
    if (!tools) return;
    endOverlap();
    setDrawer(false);
    setFocus(null);
    overlapKeys.current = [...new Set([c.a, c.b])];
    showOverlap(tools, c);
  };
  const markCheckFinding = (f: DesignFinding) => {
    if (!tools) return;
    endOverlap();
    setDrawer(false);
    setFocus(null);
    overlapKeys.current = [...new Set(f.keys)];
    markFinding(tools, f);
  };
  const showFinding = (f: Finding) => {
    if (!tools) return;
    endOverlap();
    setDrawer(false);
    setFocus(null);
    tools.isolate(f.keys, { ghost: 0.35 });
    tools.zoomTo(f.keys);
  };
  const commentFinding = (f: Finding) => {
    showFinding(f);
    // The comment keeps the view once the camera got there.
    window.setTimeout(() => startAdding(f.key ? { key: f.key, name: f.name, systemId: f.systemId } : null, { body: f.body, pin: f.pin }), 700);
  };
  const nameByKey = useMemo(() => new Map(parts.map((p) => [p.key, p.name])), [parts]);
  const compareColors = useMemo(() => {
    const m = new Map<string, string>(parts.map((p) => [p.key, COMPARE.same]));
    const keyById = new Map(parts.map((p) => [p.id, p.key]));
    for (const c of changes?.list ?? []) {
      const key = c.partId ? keyById.get(c.partId) : undefined;
      if (key) m.set(key, c.change === "added" ? COMPARE.added : c.geometry ? COMPARE.shape : COMPARE.props);
    }
    return m;
  }, [parts, changes]);
  const removed = changes?.list.filter((c) => c.change === "removed") ?? [];
  const mode: ViewerMode = vt ? (noOlder ? "cad" : "status") : changes && colors === "compare" ? "status" : "cad";
  const showVersion = (t: VersionTarget | null) => {
    versions?.clear();
    // A part What changed showed close up, the rest faint, isn't the view the next one opens at: it's framed whole.
    if (change || (vt?.mode === "compare" && vt.only)) history.replaceState(history.state, "", location.pathname + location.search + hashWithView(null));
    setVt(t);
    setVdiff(null);
    setFade(0.5);
    setListOpen(true);
    setChange(null);
    setSelected(null);
    setFocus(null);
    setIsolated(null);
    setBuilding(null);
  };
  const diffNow = !noOlder && vdiff && vdiff.of === vReady ? vdiff.list : null;
  const compared = vt?.mode === "compare" && diffNow ? vdiff!.systems : null;
  const showChange = useCallback(
    (c: ShownChange | null) => {
      setChange(c);
      setSelected(null);
      setFocus(null);
      const keys = c && (c.kind === "added" ? [c.key] : c.kind === "removed" ? [OLD + c.key] : [c.key, OLD + (c.old ?? c.key)]);
      tools?.isolate(keys, keys ? { ghost: 0.35 } : undefined);
      if (keys) tools?.zoomTo(keys, 0.4); // with what it sits on around it
      else tools?.view("fit");
    },
    [tools],
  );
  const pageTools: PageTools = {
    toNow: () => {
      if (!vt) return;
      showVersion(null);
      setTools(null); // the version's own; the live view brings its tools once it's drawn
    },
    compare: (t) => {
      setDrawer(false);
      foldOnPhone();
      showVersion(t);
    },
    openComments: (id) => {
      if (vt) showVersion(null);
      if (id) onIsolate?.(id);
      setReviewFilter(null);
      setDrawer(false);
      setSide(true);
    },
  };
  // What changed between the two versions, once every file is in (the shapes are compared).
  useEffect(() => {
    if (!tools || !vReady) return;
    let live = true;
    void tools.whenLoaded().then(() => {
      if (!live) return;
      setVdiff({ of: vReady, list: diffVersions(vReady.model, vReady.names, tools.shapeSig), systems: vt?.mode === "compare" ? changesBySystem(vReady.model, vReady.older, vReady.names, tools.shapeSig) : [] });
      if (vt?.mode === "compare" && vt.only?.length) {
        const older = new Map([...idsSince(vReady.model.placements, vReady.names)].map(([was, now]) => [now, was]));
        const only = [...vt.only, ...vt.only.map((k) => OLD + (older.get(k) ?? k))];
        tools.isolate(only);
        tools.zoomTo(only); // a view of its own, just opened
      }
    });
    return () => {
      live = false;
    };
  }, [tools, vReady, vt]);
  const versionColors = useMemo(() => {
    if (!vt || !vReady) return null;
    const changed = new Map((diffNow ?? []).flatMap((c) => [[c.key, c] as const, ...(c.before ? [[plainKey(c.before.k), c] as const] : [])]));
    const m = new Map<string, string>();
    for (const p of vReady.model.placements) {
      const c = changed.get(plainKey(p.k));
      if (vt.mode === "visit") m.set(p.k, !c ? COMPARE.same : c.change === "added" ? COMPARE.added : c.geometry ? COMPARE.shape : COMPARE.props);
      else m.set(p.k, !c ? COMPARE.same : isOld(p.k) ? VCOMP.older : VCOMP.newer);
    }
    return m;
  }, [vt, vReady, diffNow]);
  // Compare's slider: 0 the older solid and the newer clear, 1 the other way round.
  useEffect(() => {
    if (!tools || !vReady || vt?.mode !== "compare") return;
    tools.fadeGroups(new Map([...vReady.newer.map((g) => [g, fade] as const), ...vReady.older.map((g) => [g, 1 - fade] as const)]));
  }, [tools, vReady, vt, fade]);
  const vNames = useMemo(() => {
    if (!vReady) return null;
    const m = new Map<string, string>();
    for (const [k, n] of Object.entries(vReady.names)) m.set(k, n).set(OLD + k, `${n} (older)`);
    return m;
  }, [vReady]);
  // Isolate on the robot's page (Harel, 2026-11-10): the other systems' groups aren't drawn.
  // The view stays where it is, going in and coming out (Harel, 2026-12-25).
  const hiddenGroups = useMemo(() => {
    if (!model || !onlySystem) return NO_GROUPS;
    return new Set((model.groups ?? []).flatMap((g, i) => (g.systemIds.includes(onlySystem) ? [] : [i])));
  }, [model, onlySystem]);
  const framedTools = useRef<SceneTools | null>(null);
  useEffect(() => {
    if (framedTools.current === tools) tools?.keepView();
    else tools?.view("fit"); // a new 3D view: framed once
    framedTools.current = tools;
  }, [tools, hiddenGroups]);
  const shownHidden = useMemo(() => (vt ? (vt.mode === "visit" && vReady ? new Set(vReady.older) : NO_GROUPS) : hiddenGroups), [vt, vReady, hiddenGroups]);
  const shownModel = vt ? (vReady?.model ?? null) : model;

  // The system a picked part is in: its comment goes there (Harel, 2026-12-24). `g`: the copy's group,
  // else that of the newest pick of this part.
  const systemOf = (key: string, g = tools?.pickedGroups().findLast((p) => p.key === key)?.g) => systemOfPart(shownModel, key, g, systemsOf.get(plainKey(key)) ?? []);

  // The version shown, in the address beside the view (`#ver=`), so a link opens it too. A link to a
  // version is followed once, on load; one that isn't here any more leaves the address.
  const verText = vt ? linkText(kind, vt) : null;
  const verNow = useRef<string | null>(null);
  const putVersion = (text: string | null) => history.replaceState(history.state, "", location.pathname + location.search + hashWithLink(text, location.hash));
  useEffect(() => {
    if (verNow.current === verText) return;
    verNow.current = verText;
    putVersion(verText);
  }, [verText]);
  useEffect(() => {
    const link = linkFromHash(location.hash);
    if (!link) return;
    const to = link.model === kind ? (openVersion?.(link) ?? null) : null;
    void Promise.resolve().then(() => {
      if (to) return setVt(to);
      putVersion(null);
      if (link.model === kind) toast("The version in this link is gone.", true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on load
  }, []);

  // The view in the URL hash (S6): put back on load (after the Fit above), then kept up to date,
  // so a reload keeps it and the link shares it. Written only once every part is in, so a view
  // still being put back isn't overwritten half done.
  const colorsRef = useRef<string | undefined>(undefined);
  const writeHash = useRef<(() => void) | null>(null);
  useEffect(() => {
    colorsRef.current = changes ? colors : undefined;
    writeHash.current?.();
  }, [colors, changes, hidden, isolated]);
  useEffect(() => {
    if (!tools) return;
    const v = viewFromHash();
    if (v) {
      applyView(tools, v, false);
      const c = v.colors;
      if (c === "cad" || c === "compare") void Promise.resolve().then(() => setColors(c));
    }
    let live = true;
    let timer = 0;
    const write = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => live && history.replaceState(history.state, "", location.pathname + location.search + hashWithLink(verNow.current, hashWithView(captureView(tools, colorsRef.current)))), 400);
    };
    void tools.whenLoaded().then(() => {
      if (!live) return;
      writeHash.current = write;
      write();
    });
    const unWatch = tools.watch(() => writeHash.current?.());
    const unSection = tools.onSection(() => writeHash.current?.());
    const unGhosts = tools.watchGhosts(() => writeHash.current?.()); // the isolate popup's slider
    return () => {
      live = false;
      clearTimeout(timer);
      writeHash.current = null;
      unWatch();
      unSection();
      unGhosts();
    };
  }, [tools]);

  const goToView = useCallback(
    (v: ViewState) => {
      if (!tools) return;
      const clean = cleanView(v);
      if (!clean) return;
      applyView(tools, clean, true);
      if (changes && (clean.colors === "cad" || clean.colors === "compare")) setColors(clean.colors);
    },
    [tools, changes],
  );
  // The other robot's page at this view: its switch, or one of its comments here. The address already has the
  // view while its parts are still coming in, and it's the one to keep then.
  const toRobot = useCallback(
    (goal?: Parameters<RobotsHere["go"]>[1]) => {
      const seen = tools && writeHash.current && !vt ? hashWithView(captureView(tools, colorsRef.current)) : location.hash;
      robots?.go(goal?.how === "view" && goal.comment.view ? hashWithView(goal.comment.view) : seen, goal);
    },
    [robots, tools, vt],
  );
  // Both robots' comments, for the list.
  const others = robots?.comments;
  const everyones = useMemo(() => (others?.length ? [...comments, ...others].sort((a, b) => a.createdAt.localeCompare(b.createdAt)) : comments), [comments, others]);
  // Open and On it, newest first, then To check: a comment whose status moves it out stays where it
  // was, struck through, until the page is left (Harel, 2026-11-13).
  const newest = useMemo(() => [...everyones].reverse(), [everyones]);
  const open = newest.filter((c) => isActive(c.state));
  // The State filter on the column's header (Harel, 2026-11-18); Open + On it as before.
  const [stateFilter, setStateFilter] = useState<StateFilter>("active");
  // The DR's filter (Harel, 2026-11-18): one Design Review's comments, all of them (any state).
  const [reviewFilter, setReviewFilterNow] = useState<string | null>(null);
  const setReviewFilter = (id: string | null) => {
    setReviewFilterNow(id);
    setStateFilter(id ? "all" : "active");
    setRobotFilter(null);
  };
  const [robotFilter, setRobotFilter] = useState<string | null>(null); // one robot's comments only
  const pickRobotFilter = (r: string | null) => {
    setRobotFilter(r);
    if (r) setReviewFilterNow(null); // a Design Review is one robot's
  };
  const inFilters = useCallback(
    (c: ReviewComment) => inStateFilter(c.state, stateFilter) && (!reviewFilter || c.designReview?.id === reviewFilter) && (!robotFilter || c.robot?.label === robotFilter),
    [stateFilter, reviewFilter, robotFilter],
  );
  const openRows = useStickyList(newest, inFilters, `${stateFilter}|${reviewFilter ?? ""}|${robotFilter ?? ""}`);
  const listed = useMemo(() => newest.filter(inFilters), [newest, inFilters]);
  const openReview = reviews?.list.find((d) => d.open) ?? null;
  const filteredReview = reviews?.list.find((d) => d.id === reviewFilter) ?? null;
  const waitingRows = useStickyList(everyones, (c) => c.state === "to_check");
  const waiting = everyones.filter((c) => c.state === "to_check");
  const [windowed, setWindowed] = useState<string | null>(robots?.goal?.how === "open" ? robots.goal.comment.id : null);
  const windowComment = windowed ? comments.find((c) => c.id === windowed) : undefined;
  const pinNo = useMemo(() => new Map(comments.map((c, i) => [c.id, i + 1])), [comments]);
  // The author's whole view, kept on the comment (S6): its menu's Author's view (Harel, 2026-11-18).
  const viewComment = useCallback(
    (c: ReviewComment) => {
      if (c.robot?.away) return toRobot({ comment: c, how: "view" });
      if (models && c.model !== models.kind) {
        // The other model: its view goes in the address for the new 3D view to put back.
        if (c.view) history.replaceState(history.state, "", location.pathname + location.search + hashWithView(c.view));
        models.onKind(c.model);
        return;
      }
      foldOnPhone();
      if (c.view) goToView(c.view);
    },
    [goToView, models, foldOnPhone, toRobot],
  );
  // A comment's part tag: a close view of its face / edge / corner from where the camera is, picked;
  // an older comment with no anchor: its part (the copy nearest its pin). No see-through, no
  // isolate, no turning to the author's view (Harel, 2026-11-18).
  const focusComment = useCallback(
    (c: ReviewComment) => {
      if (c.robot?.away) return toRobot({ comment: c, how: "show" });
      if (models && c.model !== models.kind) return models.onKind(c.model);
      setFocus(null);
      setDrawer(false);
      foldOnPhone();
      if (c.anchors?.length && tools?.showAnchors(c.anchors.map((a) => moveAnchorBy(shiftOf, a, 1)!))) return;
      if (c.anchor && tools?.showAnchor(moveAnchorBy(shiftOf, c.anchor, 1)!)) return;
      if (c.partKey && tools && !tools.showPartAt(c.partKey, movePoint(shiftOf, c.pin, c.partKey, 1))) toast("That part isn't in this 3D model.", true);
    },
    [tools, models, foldOnPhone, shiftOf, toRobot],
  );
  useArrival(robots, tools, kind, focusComment);
  const meet = useMeeting({
    store: reviews?.meeting,
    reviews: reviews?.list,
    comments,
    tools,
    kind,
    busy: adding !== false || !!snipStep || pickingPart,
    root,
    show: (c) => {
      setBubble(null);
      setReplySnip(null);
      setReplyPart(null);
      if (!c) tools?.view("fit");
      else if (models && c.model !== models.kind) {
        if (models.both) models.onKind(c.model);
      } else if (c.partKey) focusComment(c);
      else if (c.view) viewComment(c);
      else tools?.view("fit");
    },
    onLeave: (from) => {
      setBubble(null);
      setSide(from.side);
      if (models && from.kind !== models.kind) {
        if (from.view) history.replaceState(history.state, "", location.pathname + location.search + hashWithView(from.view));
        return models.onKind(from.kind);
      }
      tools?.measure(null);
      tools?.measure("any");
      setSelected(null);
      setFocus(from.focus);
      if (from.view) goToView(from.view);
    },
  });
  const onScreen = meet.current;
  const present = (dr: DesignReview) => {
    enterFullScreen();
    setDrawer(false);
    setBubble(null);
    reviews?.meeting?.set({ at: startMeeting(comments, dr.id), from: { kind, view: tools ? captureView(tools) : null, focus, side: sideChoice } });
  };
  // Comment tags in the 3D view (Harel, 2026-11-18): only while the box beside "Comments" is
  // ticked (kept in this browser), for the comments the column lists, on the model shown. A tag
  // sits on its face / edge as found on this model, else where it was written.
  const [showTags, setShowTagsNow] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only preference
      setShowTagsNow(localStorage.getItem(TAGS_KEY) === "1");
    } catch {}
  }, []);
  const setShowTags = (on: boolean) => {
    setShowTagsNow(on);
    try {
      localStorage.setItem(TAGS_KEY, on ? "1" : "0");
    } catch {}
  };
  const [hoverId, setHoverId] = useState<string | null>(null);
  // Local checks (/dev/cad-review): the 3D view's tools in the browser console.
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") (window as unknown as { cadTools?: SceneTools | null }).cadTools = tools;
  }, [tools]);
  const [allIn, setAllIn] = useState(0); // every part file is in: anchors found again on all of them
  useEffect(() => {
    let live = true;
    tools?.whenLoaded().then(() => live && setAllIn((n) => n + 1));
    return () => {
      live = false;
    };
  }, [tools]);
  const tagged = useMemo(() => {
    if (!tools || !(showTags || presenting) || allIn < 0) return [];
    // Presenting: only the comment on screen.
    return (presenting ? (onScreen ? [onScreen] : []) : listed).flatMap((c) => {
      if (c.model !== kind || c.robot?.away) return [];
      const anchor = moveAnchorBy(shiftOf, c.anchor, 1);
      const at = anchor ? (tools.anchorPoint(anchor) ?? anchor.at) : movePoint(shiftOf, c.pin, c.partKey, 1);
      return at ? [{ c, at }] : [];
    });
  }, [tools, showTags, presenting, onScreen, listed, kind, allIn, shiftOf]);
  useEffect(() => {
    if (!tools) return;
    tools.pins(
      tagged.map(({ c, at }) => ({
        id: c.id,
        at,
        color: statusOf(c.state).color,
        avatar: c.authorAvatar,
        initials: initialsOf(c.author),
        title: `${c.author ?? "Someone"}: ${c.body.slice(0, 80)}`,
      })),
      (id) => !presenting && setBubble((b) => (b === id ? null : id)),
      setHoverId,
    );
  }, [tools, tagged, presenting]);
  const bubbleComment = bubble ? tagged.find((t) => t.c.id === bubble)?.c : undefined;
  useEffect(() => {
    tools?.popupFor(bubbleComment ? bubbleComment.id : null);
  }, [tools, bubbleComment]);
  // The comment under the mouse: its tag larger, its face / edge in hover blue.
  useEffect(() => {
    if (!tools) return;
    tools.pinHot(hoverId ?? bubble);
    const hc = hoverId ? comments.find((c) => c.id === hoverId) : undefined;
    tools.hoverAnchor(hc?.anchor && hc.model === kind ? moveAnchorBy(shiftOf, hc.anchor, 1) : null);
  }, [tools, hoverId, bubble, comments, kind, shiftOf]);
  // A picked part's name: comparing, the older version's parts are "~" + their key, and one no longer on
  // the BOM still has its name in the versions drawn.
  const nameOf = (key: string) => partByKey.get(plainKey(key))?.name ?? vReady?.names[plainKey(key)] ?? null;
  const onLocated = useCallback(() => {}, []);
  const showPart = useCallback(
    (key: string) => {
      setSelected(null);
      setDrawer(false);
      foldOnPhone();
      setFocus((f) => (f === key ? null : key));
    },
    [foldOnPhone],
  );
  // The part of the newest pick (the 3D view reports it); a tap on a pick again drops it.
  const onPick = (key: string | null) => {
    // A tap anywhere in the 3D view closes a tag's bubble (a tap on a tag never reaches here).
    setBubble(null);
    if (key) setFocus(null);
    setSelected(key);
    // + Add comment is open (it doesn't block the view): the comment is about the new pick now.
    if (key && adding !== false && !snipStep) {
      // The first pick's part stays the comment's part; later picks join it (Harel, 2026-11-18).
      const first = tools?.pickAnchors()[0]?.key ?? key;
      setAdding({ key: first, name: nameOf(first), systemId: systemOf(first, tools?.pickedGroups().find((x) => x.key === first)?.g) });
      // The measure layer takes the pick in the same click: its point is ready on the next frame.
      requestAnimationFrame(() => {
        setAddingPin(tools?.pickPoint() ?? null);
        setAddingAnchors(tools?.pickAnchors() ?? []);
      });
    }
  };
  // × on one of them in the comment window (Harel, 2026-12-24): only it goes, here and in the 3D view.
  // With none left, the comment is about the whole part.
  const dropLink = (k: number) => {
    const left = addingAnchors.filter((_, i) => i !== k);
    tools?.dropAnchor(addingAnchors[k]);
    setAddingAnchors(left);
    if (!left.length || !adding) return;
    setAddingPin(left.at(-1)!.at);
    if (left.some((a) => a.key === adding.key)) return;
    const { key } = left[0];
    setAdding({ key, name: nameOf(key), systemId: systemOf(key, tools?.pickedGroups().find((x) => x.key === key)?.g) });
  };
  const picked = selected ? { key: selected, name: nameOf(selected) } : null;
  // With several picks, the first one's part, as when they're picked with the window open.
  const addToPicked = () => {
    // Presenting, the comment on screen picked its own place: a new one isn't about that.
    if (presenting && measured.linked?.length === measured.picks.length) {
      tools?.measure(null);
      tools?.measure("any");
      return startAdding(null);
    }
    const key = tools?.pickAnchors()[0]?.key ?? selected;
    startAdding(key ? { key, name: nameOf(key), systemId: systemOf(key, tools?.pickedGroups().find((p) => p.key === key)?.g) } : null);
  };
  // Add comment here: about what's picked on that part, else the very edge, corner or face pressed
  // (Harel, 2026-12-24).
  const addHere = (key: string, here: Parameters<PageMenu>[1]) => {
    if (!tools?.pickAnchors().some((a) => a.key === key)) here?.pick();
    startAdding({ key, name: nameOf(key), systemId: systemOf(key, here?.g) });
  };
  const replyAttach: ReplyAttach = {
    part: replyPart,
    snip: replySnip,
    takeSnip: () => {
      setSnipFor("reply");
      setSnipStep("drag");
    },
    editSnip: () => {
      setSnipFor("reply");
      setSnipStep("draw");
    },
    removeSnip: () => setReplySnip(null),
    pickPart: () => setPickingPart(true),
    clearPart: () => setReplyPart(null),
    reset: () => {
      setReplySnip(null);
      setReplyPart(null);
    },
  };
  const closeWindow = () => {
    setWindowed(null);
    replyAttach.reset();
  };
  // The 3D view's right-click / long-press menu: Open part, Open system (robot page), Add comment.
  const router = useRouter();
  const pageMenu: PageMenu = (picks, here) => {
    const keys = [...new Set(picks.map(plainKey))];
    const one = keys.length === 1 ? partByKey.get(keys[0]) : undefined;
    const systems = new Set(keys.map((k) => partByKey.get(k)?.systemId ?? null));
    const system = onRobot && systems.size === 1 ? [...systems][0] : null;
    // A version shown: the older one's copies (compare) open at that one.
    const shown = vt ? (picks.some(isOld) && vt.b ? vt.b : vt.a) : null;
    const onshapeLink = keys.length === 1 ? (onshapeOf?.(keys[0], one?.systemId ?? onlySystem, shown, kind) ?? null) : null;
    return [
      ...(one ? [{ label: "Open part", run: () => void openPartWindow(one.id) }] : []),
      // The robot's page scoped to that system (?system=), as its Isolate does.
      ...(system && !presenting ? [{ label: "Open system", run: () => (onIsolate ? onIsolate(system) : router.push(`/robots/${robotId}/cad-review?system=${system}`)) }] : []),
      ...(onshapeLink ? [openInOnshape(onshapeLink)] : []),
      ...(keys.length === 1 ? [{ label: "Add comment here", run: () => addHere(picks[0], here) }] : []),
      // In the Changes tab: these parts over their copies in the version before (Harel, 2026-11-17).
      ...(!vt && compareLast && changes && colors === "compare" ? [{ label: "Compare to last version", run: () => showVersion({ mode: "compare", ...compareLast, only: keys }) }] : []),
    ];
  };
  // Share view (Wave 4, Harel 2026-12-31): this page's address with the view as it is now, and a PNG of
  // what the 3D view shows.
  const shareLink = () => {
    if (!tools) return location.href;
    const hash = hashWithLink(verNow.current, hashWithView(captureView(tools, colorsRef.current)));
    return location.origin + location.pathname + location.search + hash;
  };
  const sharePng = () => {
    const r = section.current?.getBoundingClientRect();
    if (!tools || !r) return null;
    const bg = getComputedStyle(section.current!).backgroundColor;
    return tools.snapshot({ x: 0, y: 0, w: r.width, h: r.height }, bg, "image/png")?.dataUrl ?? null;
  };
  // The panel's tabs: only those this page has.
  const panelTabs = useMemo(
    () => [{ value: "tree" as const, label: "Tree" }, ...(check ? [{ value: "check" as const, label: "Check" }] : []), ...(top ? [{ value: "integration" as const, label: "Integration" }] : [])],
    [check, top],
  );
  const [tab, setTab] = useState<PanelTab>("tree");
  // A comment's version tag lights its version in the tree, and a Design check asked for from the
  // board is run (and followed) on the Check tab.
  const run = useCheckRun();
  const lit = versions?.lit ?? null;
  const [seen, setSeen] = useState({ lit, asked: run.asked });
  if (seen.lit !== lit || seen.asked !== run.asked) {
    setSeen({ lit, asked: run.asked });
    if (lit && lit !== seen.lit) setTab("tree");
    else if (run.asked && !seen.asked && check) setTab("check");
  }
  const tabShown: PanelTab = panelTabs.some((t) => t.value === tab) ? tab : "tree";
  const focusName = focus ? (nameByKey.get(focus) ?? comments.find((c) => c.partKey === focus)?.partName ?? "The part") : null;
  // The Part colours toggle and its legend: over the 3D view on wide screens, in the Versions panel
  // on phones (Harel, 2026-11-19).
  const colourToggle = changes && !vt && (
    <>
      <Segmented
        label="Part colours"
        value={colors}
        onChange={setColors}
        options={[
          { value: "cad", label: "CAD" },
          { value: "compare", label: "Changes in last version" },
        ]}
      />
      {colors === "compare" && (
        <div className="rounded-md border border-line bg-surface/95 px-2.5 py-1.5 text-[0.6875rem] text-fg-2 shadow-sm backdrop-blur">
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <Dot c={COMPARE.shape}>Shape</Dot>
            <Dot c={COMPARE.props}>Properties</Dot>
            <Dot c={COMPARE.added}>Added</Dot>
          </div>
          {removed.length > 0 && <p className="mt-1 text-subtle">Removed: {removed.map((r) => r.name).join(", ")}</p>}
          {!changes.list.length && <p className="text-subtle">No changes in this version.</p>}
        </div>
      )}
    </>
  );

  // Esc closes the panel on a phone, then clears the picked or shown part (not under a window).
  useEffect(() => {
    if (!selected && !focus && !drawer && !isolated) return;
    // Esc: closes the phone's panel; else drops the picks and ends Isolate (shows all) (Harel,
    // 2026-11-09). It no longer folds the comments column: only its › does (Harel, 2026-11-18).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open]:not([data-floating])")) return;
      if (drawer) return setDrawer(false);
      setSelected(null);
      setFocus(null);
      tools?.measure(null);
      tools?.measure("any");
      if (isolated) {
        tools?.isolate(null);
        setIsolated(null);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selected, focus, drawer, tools, isolated]);

  return (
    <SnipMe.Provider value={me.id}>
    <VersionContext.Provider value={{ target: vt, show: showVersion, kind, robotId, canDelete: me.isAdmin, lit: versions?.lit }}>
    <CommentContext.Provider value={{ me, canTick, canApprove, reply: replyAttach, reviews: reviews?.list, drafts: reviews?.meeting?.drafts, focus: focusComment, hover: { id: hoverId, set: setHoverId }, versionLink: (c) => {
      const go = presenting ? null : versions?.link(c);
      return go
        ? () => {
            closeWindow();
            if (isPhone()) setDrawer(true);
            go();
          }
        : null;
    }, open: (c) => {
      // Opening a comment shows what it's about close up; the author's own view is in its menu
      // (Harel, 2026-11-18). The other robot's opens there.
      if (c.robot?.away) return toRobot({ comment: c, how: "open" });
      setWindowed(c.id);
      if (c.partKey) focusComment(c);
    } }}>
    <div
      ref={root}
      data-no-swipe={presenting ? "" : undefined}
      className={presenting ? "fixed inset-0 z-50 flex flex-col bg-surface sm:landscape:flex-row" : "relative -m-4 flex h-[calc(100dvh-var(--topbar-h,2.75rem))] md:-m-6"}
    >
      {drawer && <button aria-label="Close versions" onClick={() => setDrawer(false)} className="fixed inset-0 z-30 modal-backdrop lg:hidden" />}
      <aside
        className={`flex min-h-0 flex-col gap-4 overflow-y-auto border-line bg-surface p-4 lg:w-[var(--cad-panel-w,20rem)] lg:shrink-0 lg:border-r max-lg:fixed max-lg:top-[var(--review-top,2.75rem)] max-lg:bottom-0 max-lg:left-0 max-lg:z-40 max-lg:w-[min(22rem,88vw)] max-lg:border-r max-lg:shadow-xl max-lg:transition-[translate,visibility] max-lg:duration-200 max-lg:ease-snap max-lg:motion-reduce:transition-none ${presenting ? "hidden!" : ""} ${drawer ? "" : "max-lg:invisible max-lg:-translate-x-full"}`}
      >
        <div className="max-lg:hidden">
          {back?.href ? (
            <Link href={back.href} className="text-sm text-subtle hover:text-fg">
              ← {back.label}
            </Link>
          ) : back ? (
            <button onClick={back.onClick} className="press text-sm text-subtle hover:text-fg">
              ← {back.label}
            </button>
          ) : null}
          <div className="flex items-center gap-2">
            <h1 className="display min-w-0 flex-1 truncate text-3xl text-accent">{title}</h1>
            {reviews && me.isAdmin && <DesignReviewButton robotId={robotId} systems={reviews.systems} open={openReview} nextVersion={reviews.nextVersion} />}
          </div>
          {openReview && (
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-sm font-semibold text-fg-2">{`${openReview.name} is open`}</span>
              {reviews?.meeting && <PresentButton dr={openReview} onPress={() => present(openReview)} />}
            </div>
          )}
        </div>
        {/* Phones: Basepart | Final first (Harel, 2026-11-19); the panel's title row is hidden,
          so Start / Finish DR sits on top of it, then the Part colours. */}
        {(models?.both || robots) && (
          <div className="lg:hidden">
            <ViewSwitches models={models} robots={robots} onRobot={() => toRobot()} />
          </div>
        )}
        {reviews && (me.isAdmin || openReview) && (
          <div className="flex items-center gap-2 lg:hidden">
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-fg-2">{openReview ? `${openReview.name} is open` : "Design Review"}</span>
            {openReview && reviews.meeting && <PresentButton dr={openReview} onPress={() => present(openReview)} />}
            {me.isAdmin && <DesignReviewButton robotId={robotId} systems={reviews.systems} open={openReview} nextVersion={reviews.nextVersion} />}
          </div>
        )}
        <button className="btn-primary h-12 w-full justify-center text-base shadow-[0_0_18px_-4px_var(--color-accent)] active:scale-[0.98] max-lg:hidden" onClick={addToPicked}>
          + Add comment
        </button>
        {tools && <ShareView link={shareLink} png={sharePng} />}
        {colourToggle && <div className="flex flex-col items-start gap-2 lg:hidden">{colourToggle}</div>}
        {/* Tree | Check | Integration as tabs, not one long column (Wave 4, Harel 2026-12-31). Every tab
          stays mounted, hidden by CSS, so a running Design check or an open board keeps going. */}
        {panelTabs.length > 1 && <Segmented label="Panel" value={tabShown} onChange={setTab} options={panelTabs} />}
        {top && <div className={tabShown === "integration" ? "contents" : "hidden"}>{top(pageTools)}</div>}
        {check && (
          <div className={tabShown === "check" ? "contents" : "hidden"}>
          <DesignCheck
            key={kind}
            robotId={robotId}
            kind={kind}
            model={model}
            noModel={fetchFailed || model === null}
            // Not while a version or a compare is drawn: it would weigh those parts and save them as now's.
            tools={vt ? null : tools}
            names={checkNames}
            systemsOf={systemsOf}
            systems={check.systems}
            onlySystem={onlySystem}
            canCheck={check.canCheck}
            canManage={check.canManage}
            onShow={showFinding}
            onOverlap={showClashOverlap}
            onMark={markCheckFinding}
            picked={selected}
            onComment={commentFinding}
          />
          </div>
        )}
        <div className={tabShown === "tree" ? "contents" : "hidden"}>{panel(showPart, open.filter((c) => !c.robot?.away))}</div>
      </aside>
      {!presenting && <PanelResizer root={root} />}

      <section ref={section} className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-surface">
        {/* While a Design Review is open: a soft Orbit-blue glow from the 3D view's bottom left
          corner, fading out (Harel, 2026-11-18: moved here from the left panel). Over the canvas,
          never in the way of a click. */}
        {openReview && (
          <div
            aria-hidden
            className="pointer-events-none absolute bottom-0 left-0 z-[1] h-[16rem] w-[16rem]"
            style={{ backgroundImage: "radial-gradient(circle at 0% 100%, color-mix(in srgb, var(--color-accent) 42%, transparent) 0, color-mix(in srgb, var(--color-accent) 14%, transparent) 7rem, transparent 13rem)" }}
          />
        )}
        {snipStep === "drag" && <SnipOverlay onSnip={takeSnip} onCancel={() => setSnipStep(null)} />}
        <Presence robotId={robotId} tools={vt ? null : tools} kind={kind} presenting={presenting} />
        {(models?.both || robots) && !presenting && (
          <div className="absolute top-3 left-1/2 z-10 w-max max-w-[calc(100%-12.5rem)] -translate-x-1/2 max-lg:hidden">
            <ViewSwitches models={models} robots={robots} onRobot={() => toRobot()} />
          </div>
        )}
        {shownModel ? (
          <ModelCanvas
            key={vt ? `v:${vt.mode}:${vt.a.key}:${vt.b?.key ?? ""}` : "live"}
            model={shownModel}
            colors={versionColors ?? compareColors}
            mode={mode}
            locateKey={focus}
            onLocated={onLocated}
            onPick={onPick}
            names={vNames ?? nameByKey}
            onTools={setTools}
            onMeasure={setMeasured}
            onHidden={setHidden}
            hidden={shownHidden}
            menu={pageMenu}
            onIsolated={onIsolatedChange}
            bottomHost={phone ? stackHost : null}
            topHost={phone ? topHost : null}
          />
        ) : vt ? (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted">
            {vload?.state === "error" ? (
              <span className="flex flex-col items-center gap-2">
                {vload.error}
                <button type="button" className="btn min-h-9 active:scale-[0.98]" onClick={() => setVAttempt((n) => n + 1)}>
                  Retry
                </button>
              </span>
            ) : vload?.state === "missing" ? (
              <span className="flex max-w-sm flex-col items-center gap-2">
                <span>
                  {vload.pick.label}&rsquo;s 3D model wasn&rsquo;t kept: it was made before versions were saved.
                  {canBuild ? " Build it once from Onshape (a few calls, plus one per Part Studio file not stored yet); it's kept after that." : " Someone on the CAD Team with Onshape linked can build it."}
                </span>
                {canBuild && (
                  <button
                    type="button"
                    className="btn-primary min-h-9 active:scale-[0.98]"
                    disabled={!!building}
                    {...costHint(CALL_COSTS.buildVersion)}
                    onClick={() => void buildNow(vload.entry)}
                  >
                    {building ?? "Build this version"}
                  </button>
                )}
              </span>
            ) : (
              `Loading ${vt.a.label}…`
            )}
          </div>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted">
            {fetchFailed ? (
              <span className="flex flex-col items-center gap-2">
                The 3D model couldn&apos;t load.
                <button
                  type="button"
                  className="btn min-h-9 active:scale-[0.98]"
                  onClick={() => {
                    setFetchFailed(false);
                    setAttempt((n) => n + 1);
                  }}
                >
                  Retry
                </button>
              </span>
            ) : model === undefined
              ? "Loading the 3D view…"
              : kind === "basepart"
                ? "The Basepart shows here once it's exported (Update 3D view in the Onshape panel, or Update 3D model on the robot page)."
                : "The 3D view shows here once the robot's 3D model is exported (Update 3D model on the robot page)."}
          </div>
        )}

        {/* Phones: one column under the Versions icon, so nothing there covers the rest: the isolate
          popup (Harel, 2026-12-24), the Hidden box, and the version being viewed, which starts under the
          view cube. Wide screens: `contents`, each placed over the view as before. */}
        <div className="max-lg:pointer-events-none max-lg:absolute max-lg:top-16 max-lg:right-15 max-lg:left-3 max-lg:z-20 max-lg:flex max-lg:flex-col max-lg:items-start max-lg:gap-2 lg:contents">
        <div className="max-lg:flex max-lg:min-h-15 max-lg:flex-col max-lg:items-start max-lg:gap-2 lg:contents [&>*]:pointer-events-auto">
          <div ref={setTopHost} className="contents" />
          <ViewerToolbar tools={tools} hidden={hidden} stacked>
            {colourToggle}
          </ViewerToolbar>
        </div>
        {vt && (
          <div className="pointer-events-auto absolute top-3 left-1/2 z-20 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 animate-pop flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-lg border border-accent/50 bg-surface/95 px-3 py-1.5 text-xs shadow-md backdrop-blur max-lg:static max-lg:w-full max-lg:max-w-none max-lg:translate-x-0">
            {vt.mode === "visit" ? (
              <>
                <span className="font-semibold text-fg">Viewing {vt.a.label}</span>
                {noOlder ? (
                  <span className="flex flex-wrap items-center justify-center gap-x-2 text-subtle">
                    <span>{noOlder.entry ? `Changes not shown: ${noOlder.pick.label}'s 3D wasn't kept` : `Changes not shown: ${noOlder.pick.label}'s 3D couldn't load`}</span>
                    {noOlder.entry ? (
                      canBuild && (
                        <button className="press font-semibold text-accent-hover hover:underline disabled:opacity-60 pointer-coarse:min-h-9" disabled={!!building} {...costHint(CALL_COSTS.buildVersion)} onClick={() => void buildNow(noOlder.entry!)}>
                          {building ?? "Build"}
                        </button>
                      )
                    ) : (
                      <button className="press font-semibold text-accent-hover hover:underline pointer-coarse:min-h-9" onClick={() => setVAttempt((n) => n + 1)}>
                        Retry
                      </button>
                    )}
                  </span>
                ) : vt.b ? (
                  <span className="flex flex-wrap gap-x-2 text-fg-2">
                    <Dot c={COMPARE.shape}>Shape</Dot>
                    <Dot c={COMPARE.props}>Moved</Dot>
                    <Dot c={COMPARE.added}>Added</Dot>
                    <span className="text-subtle">since {vt.b.label}</span>
                  </span>
                ) : (
                  <span className="text-subtle">the first version</span>
                )}
              </>
            ) : (
              <span className="flex flex-wrap items-center gap-x-2 font-semibold text-fg">
                <Dot c={VCOMP.older}>{vt.b.label}</Dot>
                <span className="text-subtle">vs</span>
                <Dot c={VCOMP.newer}>{vt.a.label}</Dot>
              </span>
            )}
            {compared && (
              <button type="button" onClick={() => setListOpen(!listOpen)} aria-expanded={listOpen} title="The list of what changed" className="press font-semibold text-accent-hover tabular-nums hover:underline pointer-coarse:min-h-9">
                {compared.length ? `${compared.reduce((sum, s) => sum + s.rows.length, 0)} changed` : "No changes"}
              </button>
            )}
            {diffNow && vt.mode === "visit" && vt.b && <span className="text-subtle tabular-nums">{diffNow.length ? `${diffNow.length} changed` : "No changes"}</span>}
            {vt.mode === "visit" && diffNow && diffNow.some((c) => c.change === "removed") && (
              <span className="text-subtle">Removed: {diffNow.filter((c) => c.change === "removed").map((c) => c.name).join(", ")}</span>
            )}
            <button onClick={() => showVersion(null)} className="press font-semibold text-accent-hover hover:underline pointer-coarse:min-h-9">
              {vt.mode === "visit" ? "Back to current" : "Close compare"}
            </button>
          </div>
        )}
        </div>

        {/* Phones: the panel behind the Versions icon, top left (an icon only, Harel 2026-11-19). */}
        <button
          onClick={() => setDrawer(true)}
          aria-label="Versions"
          title="Versions"
          aria-expanded={drawer}
          className={`press absolute top-3 left-3 z-10 flex h-10 w-10 items-center justify-center rounded-md border border-line bg-surface/95 text-fg shadow-sm backdrop-blur active:scale-[0.98] lg:hidden ${presenting ? "hidden!" : ""}`}
        >
          <Icon name="history" className="h-5 w-5" />
        </button>
        {/* Phones: the isolated system beside it (clear of the view cube), a tap goes back to the
          whole robot. */}
        {onlySystem && back?.onClick && (
          <button onClick={back.onClick} className="press absolute top-3 left-16 z-10 flex h-10 max-w-[calc(100%-12.5rem)] items-center gap-1.5 rounded-md border border-accent/50 bg-surface/95 px-3 text-sm font-semibold text-fg shadow-sm backdrop-blur active:scale-[0.98] lg:hidden" title="Back to the whole robot">
            <span className="truncate">{title}</span>
            <span className="text-subtle">✕</span>
          </button>
        )}


        {/* Phones: + Add comment at the bottom. Presenting an open Design Review: on every screen. */}
        <button
          className={`btn-primary absolute bottom-4 left-1/2 z-10 h-12 -translate-x-1/2 px-6 text-base shadow-[0_0_18px_-4px_var(--color-accent)] active:scale-[0.98] ${!presenting ? "lg:hidden" : !meet.dr?.open ? "hidden!" : ""}`}
          onClick={addToPicked}
        >
          + Add comment
        </button>
        {/* Phones: the rotation lock, bottom left (Harel, 2026-11-19): on, one finger moves the
          part under it along its mate instead of turning the view; pinch still zooms and two
          fingers still move the view. */}
        <button
          onClick={() => setRotLock(!rotLock)}
          aria-pressed={rotLock}
          aria-label={rotLock ? "Unlock rotation" : "Lock rotation"}
          title={rotLock ? "Unlock rotation" : "Lock rotation: one finger moves parts"}
          className={`press absolute bottom-4 left-3 z-10 flex h-12 w-12 items-center justify-center rounded-md border shadow-sm backdrop-blur active:scale-[0.98] lg:hidden ${rotLock ? "border-accent bg-accent text-white shadow-[0_0_14px_-4px_var(--color-accent)]" : "border-line bg-surface/95 text-fg-2"}`}
        >
          <Icon name={rotLock ? "lock" : "unlock"} className="h-5 w-5" />
        </button>

        {/* What's picked: its size, or between two picks distance and angle (bottom right, like
            Onshape's measure box, a bit bigger since 2026-11-11 (Harel); on a phone above + Add
            comment). */}
        {adding !== false && (
          <AddCommentDialog
            // Stays mounted (the text is kept) while the snip is taken and drawn on.
            open={!snipStep}
            onClose={() => !snipStep && closeAdding()}
            robotId={robotId}
            target={target}
            part={adding}
            links={adding ? addingAnchors.map((a) => ({ what: anchorKindName(a), part: a.key === adding.key ? null : (nameOf(a.key) ?? "Another part") })) : []}
            onDropLink={dropLink}
            onClearPart={() => {
              setAdding(null);
              setAddingAnchors([]);
              setAddingPin(null);
            }}
            snip={snipDraft}
            onSnip={() => {
              setSnipFor("comment");
              setSnipStep("drag");
            }}
            onEditSnip={() => {
              setSnipFor("comment");
              setSnipStep("draw");
            }}
            onRemoveSnip={() => setSnipDraft(null)}
            at={addingAt}
            model={kind}
            robot={robots?.label}
            initialBody={addingBody}
            ownWords={ownWords}
            onBody={(t) => {
              words.current = t;
              keepDraft();
            }}
          />
        )}
        {tools && bubbleComment && createPortal(<CommentBubble c={bubbleComment} onClose={() => setBubble(null)} onOpen={() => setWindowed(bubbleComment.id)} />, tools.popupHost())}
        {/* Phones: one stack above + Add comment and the rotation lock (phone audit G2, Harel
          2026-11-19) for everything that used to sit there on its own and cover the rest: the
          Measure box at the top, then the compare slider, the Showing / Isolated chip, and the 3D
          view's own panels (Move, Exploded view, Ghosts, files failed: `stackHost`). Wide screens:
          `contents`, each placed over the view as before. */}
        <div className="max-lg:pointer-events-none max-lg:absolute max-lg:inset-x-3 max-lg:bottom-20 max-lg:z-20 max-lg:flex max-lg:flex-col max-lg:items-center max-lg:gap-2 lg:contents [&>*]:pointer-events-auto">
          <MeasureBox
            measured={measured}
            // Phones: the comment sheet is over it, and would leave half of it showing when small.
            // Presenting: only for what's picked by hand, not on every comment's own place.
            className={`max-lg:static max-lg:self-end ${vt?.mode === "compare" ? "lg:bottom-16" : "lg:bottom-3"} ${adding !== false ? "max-sm:hidden" : ""} ${presenting && measured.linked?.length === measured.picks.length ? "hidden!" : ""}`}
            onClear={() => {
              setSelected(null);
              tools?.measure(null);
              tools?.measure("any");
            }}
          />
          {compared && listOpen && <ChangeList systems={compared} shown={change && isolated?.some((k) => plainKey(k) === change.key) ? change : null} onShow={showChange} onClose={() => setListOpen(false)} phone={phone} />}
          {vt?.mode === "compare" && vReady && (
            <div className="flex w-[min(26rem,calc(100%-1.5rem))] items-center gap-3 rounded-lg border border-line bg-surface/95 px-3 py-2 text-xs shadow-md backdrop-blur max-lg:w-full lg:absolute lg:bottom-4 lg:left-1/2 lg:z-20 lg:-translate-x-1/2">
              <span className="max-w-[7rem] shrink-0 truncate font-semibold" style={{ color: VCOMP.older }}>
                {vt.b.label}
              </span>
              <input type="range" min={0} max={1} step={0.01} value={fade} onChange={(e) => setFade(Number(e.target.value))} className="min-w-0 flex-1 accent-[var(--color-accent)] pointer-coarse:h-9" aria-label="Fade between the two versions" />
              <span className="max-w-[7rem] shrink-0 truncate font-semibold" style={{ color: VCOMP.newer }}>
                {vt.a.label}
              </span>
            </div>
          )}
          {/* No pop-up on a pick: the right-click / long-press menu does Isolate, Hide, Open part and
              Open system, like Onshape (Harel, 2026-11-11). This chip stays while a part is shown:
              the quick way back on a phone. Isolated parts have the 3D view's own isolate popup
              (ghosts and Exit isolate, Harel 2026-12-22), so the chip no longer shows for them. */}
          {focusName && (
            <div className="flex animate-pop items-center gap-2 rounded-full border border-emerald-500/50 bg-surface/95 px-3 py-1.5 text-xs shadow-sm backdrop-blur lg:absolute lg:top-3 lg:left-3 lg:z-20">
              <span className="font-semibold whitespace-nowrap text-fg">{`Showing ${focusName}`}</span>
              <button
                onClick={() => {
                  setFocus(null);
                  tools?.isolate(null);
                  setIsolated(null);
                }}
                className="press font-semibold whitespace-nowrap text-accent-hover hover:underline pointer-coarse:min-h-9"
              >
                Show all
              </button>
            </div>
          )}
          <div ref={setStackHost} className="contents" />
        </div>
      </section>
      <MeetingCard meet={meet} robotId={robotId} nextVersion={reviews?.nextVersion ?? 1} onView={viewComment} />
      {/* Open comments, and below them those waiting for approval. Wide screens: a column of
        its own right of the 3D view, so the view (its Fit, its view cube) isn't under it.
        Narrower: over the view's right side, under the view cube and its ▾ (8.25 rem, touch too).
        Phones:
        folded at first, then over the whole 3D view (Harel, 2026-11-19). */}
      {(!side || sideChoice === null) && !presenting && (
        <button
          onClick={() => setSide(true)}
          title="Show comments"
          className={`${sideChoice === null ? "lg:hidden" : ""} press absolute top-[8.25rem] right-3 z-10 flex w-9 flex-col items-center gap-2 rounded-md border border-line bg-surface/95 py-3 text-xs font-semibold text-fg-2 shadow-md hover:bg-raised xl:static xl:shrink-0 xl:rounded-none xl:border-y-0 xl:border-r-0 xl:shadow-none`}
        >
          <span aria-hidden>‹</span>
          <span className="rounded-full bg-amber-500/15 px-1.5 text-warn tabular-nums">{open.length}</span>
          <span className="[writing-mode:vertical-rl]">Comments</span>
          {/* The open Design Review, where new comments go: on a phone the Versions panel was the
            only place showing it (phone audit G9, Harel 2026-11-19). */}
          {openReview && (
            <span translate="no" className="rounded bg-accent/15 px-0.5 py-1 text-[0.625rem] font-bold text-accent-hover [writing-mode:vertical-rl]" title={`${openReview.name} is open: new comments join it`}>
              {openReview.name}
            </span>
          )}
        </button>
      )}
      {side && !presenting && <PanelResizer root={root} side="right" />}
      <div data-comments className={`absolute z-10 flex flex-col gap-2 max-lg:inset-0 max-lg:z-30 max-lg:bg-surface max-lg:p-3 lg:top-[8.25rem] lg:right-3 lg:max-h-[calc(100%-12.75rem)] lg:w-[min(20rem,calc(100%-1.5rem))] xl:static xl:max-h-none xl:w-[var(--cad-comments-w,18rem)] xl:shrink-0 xl:overflow-y-auto xl:border-l xl:border-line xl:bg-surface xl:p-3 ${presenting ? "hidden!" : ""} ${sideChoice === null ? "max-lg:hidden" : side ? "" : "hidden"}`}>

        <Popup
          title="Comments"
          count={listed.length}
          onHide={() => setSide(false)}
          tone="amber"
          className={`max-lg:flex-1 ${canApprove ? "xl:[flex:var(--cad-split-a)]" : ""}`}
          big
          twoRows={!!reviews?.list.length}
          lead={
            <label className="-ml-1 flex h-9 w-8 shrink-0 cursor-pointer items-center justify-center" title="Show the comments as tags in the 3D view">
              <input type="checkbox" className="h-4 w-4 accent-[var(--color-accent)]" checked={showTags} onChange={(e) => setShowTags(e.target.checked)} aria-label="Show comment tags in 3D" />
            </label>
          }
          tools={
            <>
              <StateFilterMenu value={stateFilter} onChange={setStateFilter} robot={robots && { value: robotFilter, onChange: pickRobotFilter }} />
              {reviews && <ReviewFilterMenu list={reviews.list} value={reviewFilter} onChange={setReviewFilter} />}
            </>
          }
        >
          {filteredReview && reviews?.meeting && (
            <li className="mb-2 flex items-center justify-between gap-2 px-1">
              <span className="min-w-0 truncate text-xs font-semibold text-fg-2">{filteredReview.open ? `${filteredReview.name} is open` : `${filteredReview.name} is finished`}</span>
              <PresentButton dr={filteredReview} onPress={() => present(filteredReview)} />
            </li>
          )}
          {openRows.length ? (
            onRobot ? (
              <BySystem rows={openRows} onIsolate={onIsolate}>
                {({ c, gone }) => <CommentRow key={c.id} c={c} gone={gone} n={pinNo.get(c.id)} onView={viewComment} onFocus={showPart} />}
              </BySystem>
            ) : (
              openRows.map(({ c, gone }) => <CommentRow key={c.id} c={c} gone={gone} n={pinNo.get(c.id)} onView={viewComment} onFocus={showPart} />)
            )
          ) : (
            <li className="p-2 text-xs text-muted">{stateFilter === "active" ? "No open comments." : "No comments in this state."}</li>
          )}
        </Popup>
        {canApprove && <SplitResizer root={root} />}
        {canApprove && (
          <Popup title={me.isMentor ? "To check · waiting for you" : "To check"} count={waiting.length} tone="violet" className="max-lg:max-h-[40%] xl:[flex:var(--cad-split-b)]">
            {waitingRows.length ? (
              onRobot ? (
                <BySystem rows={waitingRows} onIsolate={onIsolate}>
                  {({ c, gone }) => <CommentRow key={c.id} c={c} gone={gone} n={pinNo.get(c.id)} onView={viewComment} onFocus={showPart} />}
                </BySystem>
              ) : (
                waitingRows.map(({ c, gone }) => <CommentRow key={c.id} c={c} gone={gone} n={pinNo.get(c.id)} onView={viewComment} onFocus={showPart} />)
              )
            ) : (
              <li className="p-2 text-xs text-muted">Nothing to check.</li>
            )}
          </Popup>
        )}
      </div>

      {vt?.mode === "visit" && vt.commit && diffNow && (
        <CadCommitWindow
          open
          onClose={() => setVt({ ...vt, commit: false })}
          robotId={robotId}
          what={kind === "basepart" ? "Basepart" : "CAD"}
          title={`Commit window · ${vt.a.label}`}
          changes={diffNow.map((c) => ({ ...c, ...(c.before ? { before: { ...c.before, k: plainKey(c.before.k) } } : {}) }))}
        />
      )}
      {windowComment && <CommentWindow c={windowComment} open={!snipStep && !pickingPart} onClose={() => !snipStep && !pickingPart && closeWindow()} onFocus={showPart} onView={viewComment} />}
      {pickingPart && (
        <div className="fixed top-[calc(var(--review-top,2.75rem)+0.75rem)] left-1/2 z-40 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-lg border border-line bg-surface/95 px-3 py-2 text-sm shadow-lg backdrop-blur">
          <span className="min-w-0 truncate text-fg-2">{picked ? (picked.name ?? "A part placed in CAD") : "Pick the part in the 3D view"}</span>
          <button
            className="btn-primary h-8 shrink-0 px-3 text-xs active:scale-[0.98] pointer-coarse:h-9"
            disabled={!picked}
            onClick={() => {
              if (picked) setReplyPart({ key: picked.key, name: picked.name });
              setPickingPart(false);
            }}
          >
            Link it
          </button>
          <button className="btn h-8 shrink-0 px-3 text-xs active:scale-[0.98] pointer-coarse:h-9" onClick={() => setPickingPart(false)}>
            Cancel
          </button>
        </div>
      )}
      {snipStep === "draw" && draftNow && (
        <SnipEditor
          title="Snip"
          src={draftNow.dataUrl}
          w={draftNow.w}
          h={draftNow.h}
          initial={draftNow.strokes.map((l) => ({ ...l, by: me.id }))}
          me={me.id}
          isAuthor
          onClose={() => setSnipStep(null)}
          onConfirm={(lines) => {
            setDraftNow({ ...draftNow, strokes: lines.map(({ c, s, p }) => ({ c, s, p })) });
            setSnipStep(null);
          }}
        />
      )}
    </div>
    </CommentContext.Provider>
    </VersionContext.Provider>
    </SnipMe.Provider>
  );
}

// Copy link copies the view's address; PNG saves the 3D view as a picture.
function ShareView({ link, png }: { link: () => string; png: () => string | null }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link());
      toast("Link to this view copied");
    } catch {
      toast("Couldn't copy the link: copy it from the address bar.", true);
    }
  };
  const save = () => {
    const url = png();
    if (!url) return toast("Couldn't take a picture of the 3D view.", true);
    const a = document.createElement("a");
    a.href = url;
    a.download = `OrbitParts view ${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
  };
  return (
    <div className="flex gap-2">
      <button type="button" className="btn h-10 flex-1 justify-center whitespace-nowrap active:scale-[0.98]" onClick={() => void copy()} title="Copy a link that opens this page at this view">
        <Icon name="link" />
        <span>Share view</span>
      </button>
      <button type="button" className="btn h-10 justify-center whitespace-nowrap active:scale-[0.98]" onClick={save} title="Download the 3D view as a picture">
        <Icon name="download" />
        <span>PNG</span>
      </button>
    </div>
  );
}

function Dot({ c, children }: { c: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2 w-2 rounded-full" style={{ background: c }} />
      {children}
    </span>
  );
}

const NO_GROUPS = new Set<number>();
type PanelTab = "tree" | "check" | "integration";
// Below Tailwind's lg (64rem): the phone layout.
const isPhone = () => typeof window !== "undefined" && window.matchMedia("(max-width: 63.98rem)").matches;
const TAGS_KEY = "orbit-cad-comment-tags";
const initialsOf = (name: string | null) =>
  (name ?? "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

// The robot's comments in a section per system, the whole robot's first, like CAD's old board
// (Harel, 2026-11-10): a tap on a name folds its section, Isolate scopes the page to the system.
type Row = { c: ReviewComment; gone: boolean };

function BySystem({ rows, onIsolate, children }: { rows: Row[]; onIsolate?: (systemId: string) => void; children: (r: Row) => React.ReactNode }) {
  const groups = new Map<string, { id: string | null; name: string; here: boolean; list: Row[] }>();
  for (const r of rows) {
    // The other robot's comments stand with the same system's here (Harel, 2026-12-29).
    const at = sectionOf(r.c);
    const k = at.id ?? "";
    const g = groups.get(k) ?? { id: at.id, name: at.id ? (at.name ?? "System") : "Whole robot", here: at.here, list: [] };
    g.list.push(r);
    groups.set(k, g);
  }
  const list = [...groups.values()].sort((a, b) => (a.id === null ? -1 : b.id === null ? 1 : a.name.localeCompare(b.name)));
  return list.map((g) => (
    <SystemSection key={g.id ?? "robot"} name={g.name} team={!!g.id} count={g.list.filter((r) => !r.gone).length} onIsolate={g.here && onIsolate ? () => onIsolate(g.id!) : undefined}>
      {g.list.map(children)}
    </SystemSection>
  ));
}

// A section of the column (Harel, 2026-11-18): a bold name on a tinted band with an accent bar on
// its left, easy to spot at a glance; the comment cards under it keep their own borders, so the
// section has no outline of its own, only space before the next one.
function SystemSection({ name, team, count, onIsolate, children }: { name: string; team: boolean; count: number; onIsolate?: () => void; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <li className="mb-4 list-none last:mb-0">
      <div className="flex items-center overflow-hidden rounded-md border-l-[3px] border-accent bg-accent/10">
        <button onClick={() => setOpen(!open)} aria-expanded={open} className="press flex min-h-10 min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left text-[0.9375rem] font-bold text-fg hover:bg-accent/10">
          <span className={`text-xs text-subtle transition-transform ${open ? "" : "-rotate-90"}`}>▾</span>
          <span translate={team ? "no" : undefined} className="min-w-0 flex-1 truncate">
            {name}
          </span>
          <span className="rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">{count}</span>
        </button>
        {onIsolate && (
          <button onClick={onIsolate} className="press min-h-10 px-2.5 py-1.5 text-xs font-semibold text-accent-hover hover:underline" title={`Show only ${name}`}>
            Isolate
          </button>
        )}
      </div>
      {open && <ul className="mt-2">{children}</ul>}
    </li>
  );
}

// `twoRows`: the tools go under the title on wide screens. With Design Reviews there are two filters, and
// beside the title they pushed Hide comments out of the column.
function Popup({ title, count, onHide, tone, big = false, twoRows = false, tools, lead, className = "", children }: { title: string; count: number; onHide?: () => void; tone: "amber" | "violet"; big?: boolean; twoRows?: boolean; tools?: React.ReactNode; lead?: React.ReactNode; className?: string; children: React.ReactNode }) {
  const badge = tone === "amber" ? "bg-amber-500/15 text-warn" : "bg-violet-500/15 text-violet-600 dark:text-violet-300";
  return (
    <div className={`flex min-h-0 flex-col overflow-hidden rounded-lg border border-line bg-surface/95 shadow-md backdrop-blur ${className}`}>
      {/* No folding up and down: the column folds sideways from the arrow (Harel, 2026-11-11).
        `big`: the Comments header, a bit taller to hold its filters (Harel, 2026-11-18). */}
      {/* Phones: the comments cover the 3D view, and a tap anywhere on this row closes them
        (Harel, 2026-11-19); its checkbox and filters keep their taps to themselves (menus opened
        from them too: React bubbles through portals). */}
      <div
        onClick={onHide ? () => isPhone() && onHide() : undefined}
        className={`flex items-center px-3 font-semibold text-fg ${onHide ? "max-lg:cursor-pointer" : ""} ${big ? "min-h-12 gap-1.5 py-2 text-base" : "gap-2 py-2 text-sm pointer-coarse:min-h-11"} ${twoRows ? "lg:flex-wrap" : ""}`}
      >
        {lead && (
          <span className="contents" onClick={(e) => e.stopPropagation()}>
            {lead}
          </span>
        )}
        <span className={`min-w-0 truncate ${big ? "shrink-0" : ""}`}>{title}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${badge}`}>{count}</span>
        <span className="flex-1" />
        {tools && (
          <span className={twoRows ? "contents lg:order-last lg:flex lg:basis-full lg:items-center lg:justify-end lg:gap-1.5" : "contents"} onClick={(e) => e.stopPropagation()}>
            {tools}
          </span>
        )}
        {onHide && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onHide();
            }}
            title="Hide comments"
            aria-label="Hide comments"
            className="press -mr-1 rounded px-1.5 text-subtle hover:bg-raised hover:text-fg active:scale-[0.98] pointer-coarse:min-h-9 pointer-coarse:min-w-9"
          >
            <span className="max-lg:hidden">›</span>
            <Icon name="close" className="h-4 w-4 lg:hidden" />
          </button>
        )}
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto border-t border-line p-1">{children}</ul>
    </div>
  );
}

// The divider between Comments and To check on wide screens (Harel, 2026-11-18): dragged up or
// down, it shares the column's height between them (each list scrolls on its own); kept in this
// browser, double-click goes back to each one's natural height. Written straight onto the column as
// `--cad-split-a` / `-b` (flex values), like the column's width.
const SPLIT_KEY = "orbit-cad-comments-split";
function SplitResizer({ root }: { root: React.RefObject<HTMLDivElement | null> }) {
  const col = () => root.current?.querySelector<HTMLElement>("[data-comments]") ?? null;
  const set = (share: number | null) => {
    const el = col();
    if (!el) return;
    if (share === null) {
      el.style.removeProperty("--cad-split-a");
      el.style.removeProperty("--cad-split-b");
    } else {
      el.style.setProperty("--cad-split-a", `${share} 1 0%`);
      el.style.setProperty("--cad-split-b", `${1 - share} 1 0%`);
    }
  };
  useEffect(() => {
    try {
      const v = Number(localStorage.getItem(SPLIT_KEY));
      if (v > 0 && v < 1) set(v);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on load
  }, []);
  const save = (share: number | null) => {
    set(share);
    try {
      if (share === null) localStorage.removeItem(SPLIT_KEY);
      else localStorage.setItem(SPLIT_KEY, String(share));
    } catch {}
  };
  const start = (e: React.PointerEvent<HTMLDivElement>) => {
    const handle = e.currentTarget;
    const above = handle.previousElementSibling as HTMLElement | null;
    const below = handle.nextElementSibling as HTMLElement | null;
    if (!above || !below || e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const top = above.getBoundingClientRect().top;
    const height = below.getBoundingClientRect().bottom - top;
    let share = above.getBoundingClientRect().height / height;
    let frame = 0;
    const move = (ev: PointerEvent) => {
      // Each keeps at least its header and a row or two.
      share = Math.min(0.85, Math.max(0.15, (ev.clientY - top) / height));
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => set(share));
    };
    const end = () => {
      cancelAnimationFrame(frame);
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      document.body.classList.remove("select-none", "cursor-row-resize");
      save(share);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    document.body.classList.add("select-none", "cursor-row-resize");
  };
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label="Drag to share the height between Comments and To check"
      title="Drag to resize, double-click to reset"
      onPointerDown={start}
      onDoubleClick={() => save(null)}
      className="group relative -my-2 hidden h-2 shrink-0 cursor-row-resize touch-none xl:block"
    >
      <span className="absolute inset-x-2 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-accent opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-active:opacity-100" />
    </div>
  );
}

// The panel's width on wide screens, dragged from its right edge like the shell's side columns
// (Harel, 2026-11-09): written straight onto the screen while dragging, kept in this browser.
// Double-click goes back to the normal width. Narrowest: 100 px (Harel, 2026-11-09).
// `side`: "left" the panel (handle on its right edge), "right" the comments column (handle on its
// left edge, dragging left widens it) (Harel, 2026-11-11).
function PanelResizer({ root, side = "left" }: { root: React.RefObject<HTMLDivElement | null>; side?: "left" | "right" }) {
  const PANEL_KEY = side === "left" ? "orbit-cad-panel-w" : "orbit-cad-comments-w";
  const PANEL_DEFAULT = side === "left" ? 320 : 288;
  const target = side === "left" ? "aside" : "[data-comments]";
  const set = (w: number) => root.current?.style.setProperty(side === "left" ? "--cad-panel-w" : "--cad-comments-w", `${w}px`);
  useEffect(() => {
    try {
      const w = Number(localStorage.getItem(PANEL_KEY));
      if (w) set(w);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on load
  }, []);
  const save = (w: number) => {
    set(w);
    try {
      localStorage.setItem(PANEL_KEY, String(w));
    } catch {}
  };
  const start = (e: React.PointerEvent<HTMLDivElement>) => {
    const aside = root.current?.querySelector<HTMLElement>(target);
    if (!aside || e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const w0 = aside.getBoundingClientRect().width;
    const x0 = e.clientX;
    const max = Math.max(PANEL_DEFAULT, window.innerWidth / 2);
    let w = w0;
    let frame = 0;
    const move = (ev: PointerEvent) => {
      w = Math.round(Math.min(max, Math.max(100, w0 + (side === "left" ? 1 : -1) * (ev.clientX - x0))));
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => set(w));
    };
    const end = () => {
      cancelAnimationFrame(frame);
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      document.body.classList.remove("select-none", "cursor-col-resize");
      save(w);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    document.body.classList.add("select-none", "cursor-col-resize");
  };
  return (
    <div className={`relative z-10 hidden w-0 ${side === "left" ? "lg:block" : "xl:block"}`}>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Drag to resize the panel"
        title="Drag to resize, double-click to reset"
        onPointerDown={start}
        onDoubleClick={() => save(PANEL_DEFAULT)}
        className="group absolute inset-y-0 -left-1.5 w-3 cursor-col-resize touch-none"
      >
        <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-accent opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-active:opacity-100" />
      </div>
    </div>
  );
}
