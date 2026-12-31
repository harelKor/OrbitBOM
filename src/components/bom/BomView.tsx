"use client";

import { useFitRow } from "@/components/ui/useFitRow";
import { usePathname, useSearchParams } from "next/navigation";
import { Fragment, Suspense, lazy, useEffect, useEffectEvent, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { useById } from "@/components/ui/useById";
import { useProgressive } from "@/components/ui/useProgressive";
import { useSame } from "@/components/ui/useSame";
import { READY_FOR_QA, STATUSES, statusText } from "@/config/statuses";
import { planPartUpdate, type PartChanges } from "@/lib/parts/changes";
import { computeStatus } from "@/lib/status";
import { BulkEditBar } from "./BulkEditBar";
import { useFilters } from "@/components/shell/FilterContext";
import { SearchStrip } from "@/components/shell/SearchStrip";
import { usePermissions } from "@/components/shell/ModeContext";
import { BUILD_STATUSES, NOTE_STATUSES } from "@/components/shell/mode";
import { useEscape } from "@/components/ui/useEscape";
import { holdTarget, useLongPress } from "@/components/ui/longPress";
import { useBoxSelect } from "@/components/ui/useBoxSelect";
import { BULK_ASK_EVENT, BULK_SELECTION_EVENT, BULK_TOGGLE_EVENT, type BulkSelectionDetail, type BulkToggleDetail } from "@/components/dashboard/modelEvents";
import { DrawingsBar } from "./DrawingsBar";
import { MergeBar, type MergeInfo } from "./MergeBar";
import { missingFabSetup } from "@/lib/parts/fabSetup";
import { RELEASED_STATUS, ReleaseBar } from "./ReleaseBar";
import { unlinkedCots } from "./ReleaseChecklist";
import { ReleaseLine } from "./ReleaseLine";
import { releaseBlockers, type ReleaseReason } from "./releaseReasons";
import { isShow, managing, STEPS, toMakeDrawing, whatsLeft, type Manage, type Step } from "./whatsLeft";
import { UpdateLeft, WhatsLeftLine } from "./WhatsLeftLine";
import { SuggestBar } from "./SuggestBar";
import { ApproveButton } from "./ApproveButton";
import { useBomMenu, type BomMenuItem } from "./BomMenu";
import { ManualPartDialog } from "./ManualPartDialog";
import { AssemblyBar, type AssemblyMode } from "./AssemblyBar";
import { isDone, isInRobot, isUnreleased } from "@/lib/status";
import { useRouter } from "next/navigation";
import { askOpen3d } from "@/components/dashboard/open3d";
import { MERGE_PREFIX, fanOutEdit, isMergeId, mergedRow } from "@/lib/merges/merge";
import type { VersionTags } from "@/lib/versions/tags";
import { BomProvider, type InventoryName, type SpareCopy } from "./BomContext";
import { matchesPills, matchesTopBar } from "./filter";
import { FilterPills } from "./FilterPills";
import { FilterChips, NoMatch, StatusFilter, type FilterChip } from "./ActiveFilters";
import { getMachine } from "@/config/machines";
import { GroupCards } from "./GroupCards";
import { OptionList, Popover } from "./Popover";
import { useMaterials } from "@/components/shell/MaterialColors";
import { anySetUp, findGroup, groupParts, matchesType, type PartType } from "@/lib/parts/bomGroups";
import { PartCard } from "./PartCard";
import { PartList, PartListRow } from "./PartListRow";
import { useStoredChoice } from "@/components/ui/useStoredChoice";
import { ViewPicker } from "@/components/ui/ViewPicker";

const VIEW_LABELS = { card: "Cards", list: "List", table: "Table", kanban: "Kanban" } as const;
import { TableView } from "./TableView";
import { partTitle, type CardPart } from "./types";
import { toast } from "@/components/ui/Toaster";
import { Icon } from "@/components/ui/Icon";
import { useNamingDraft, type NamingSetup } from "@/components/naming/useNamingDraft";
import { usePartSave } from "@/components/bom/usePartSave";
import { useSavedAhead } from "@/components/bom/useSavedAhead";

// Parts grouped by system, systems in name order.
function bySystem(parts: CardPart[]): [string, CardPart[]][] {
  const groups = new Map<string, CardPart[]>();
  for (const p of parts) groups.set(p.systemName, [...(groups.get(p.systemName) ?? []), p]);
  return [...groups].sort(([a], [b]) => a.localeCompare(b));
}

// A merge's row, with its parts that wait for QA: they are checked one by one.
const rowOfMerge = (merge: MergeInfo, members: CardPart[]): CardPart => ({ ...mergedRow(merge, members), qaParts: members.filter((m) => computeStatus(m) === READY_FOR_QA) });

type View = "card" | "list" | "table" | "kanban";
const LOOKS = ["card", "list"] as const; // the views every mode has, remembered by this browser
const TYPE_LABELS: Record<PartType, string> = { all: "All", cots: "COTS", inhouse: "In-house", factory: "In Factory" };

// Big, and opened now and then: they load when picked, not with every robot and system page.
const KanbanView = lazy(() => import("./KanbanView").then((m) => ({ default: m.KanbanView })));
const SetUpWindow = lazy(() => import("./SetUpWindow").then((m) => ({ default: m.SetUpWindow })));
const NamingPanel = lazy(() => import("@/components/naming/NamingPanel").then((m) => ({ default: m.NamingPanel })));

const NO_INVENTORY: InventoryName[] = [];
const NO_MERGES: MergeInfo[] = [];
const SHOWN_LABEL: Record<Manage, string> = { shop: "In the shop", qa: "Waiting for QA", late: "Late orders" };
const NO_NAMES: Step[] = ["setup", "draw", "release"]; // a Project: its parts have no codes
const LOADING = <p className="py-8 text-center text-sm text-muted">Loading…</p>;

// The BOM page body (ref §3): the top bar's search, Material and Process pills, the Type dropdown, a Status select,
// the Cards / List / Table / Kanban views, and (Edit mode) Bulk edit and Merge. Edits show at once and
// roll back if the save fails.
export function BomView({
  parts: sentParts,
  inventory = NO_INVENTORY,
  isAdmin = false,
  showSystem = false,
  allowBulkEdit = true,
  merges: sentMerges = NO_MERGES,
  mergeSystemId,
  robotId,
  groupBySystem = false,
  allowRelease = false,
  versions,
  stickyToolbar = false,
  spares = false,
  naming,
}: {
  parts: CardPart[];
  inventory?: InventoryName[];
  isAdmin?: boolean;
  showSystem?: boolean;
  allowBulkEdit?: boolean;
  merges?: MergeInfo[];
  mergeSystemId?: string; // set on a system page: enables Merge parts
  robotId?: string; // enables Locate on the cards
  groupBySystem?: boolean; // card view: one collapsible section per system
  stickyToolbar?: boolean; // a system page: the toolbar stays under the top bar while scrolling
  allowRelease?: boolean; // a system page: the Release button (View and Edit mode)
  versions?: VersionTags; // a system page: the cards' Up to date / Outdated tags
  spares?: boolean; // Robot A: Need spare (admins) and the cards' Fabricate spare? (Harel, 2026-12-13)
  naming?: NamingSetup; // a system page: the Naming panel (plan/part-naming.md)
}) {
  // A refresh after a save sends every part again: the unchanged ones stay the same objects.
  const parts = useSame(sentParts);
  const versionTags = useSame(versions);
  const merges = useSame(sentMerges);
  const inventoryNames = useSame(inventory);
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { canManage, canShape, canWork, canDraw, canReview, mode: role } = usePermissions();
  // A system page gives the CAD Team the admin's toolbar too: Table and Kanban, Bulk edit, Merge
  // parts and + Manual part (deletes and settings stay with admins in Edit).
  const edit = canManage || (canShape && !!mergeSystemId);
  // Cards or List in any mode (this browser remembers which); Table and Kanban are Edit-mode views.
  const [look, setLook] = useStoredChoice("orbit-bom-view", LOOKS, "card");
  const asked = searchParams.get("view");
  const view: View = edit && (asked === "table" || asked === "kanban") ? asked : look;
  const setView = (v: View) => {
    const params = new URLSearchParams(searchParams);
    if (v === "card" || v === "list") {
      setLook(v);
      params.delete("view");
    } else params.set("view", v);
    // Only the URL changes: the views are drawn here from the same parts, so there is nothing to
    // ask the server for.
    window.history.replaceState(null, "", `${pathname}${params.size ? `?${params}` : ""}`);
  };

  const show = (state: typeof parts, { ids, changes }: { ids: string[]; changes: PartChanges }) => {
      // A merged row's edit lands on its members, the way the server applies it.
      const perPart = new Map<string, PartChanges>();
      for (const id of ids) {
        const merge = isMergeId(id) ? merges.find((m) => `${MERGE_PREFIX}${m.id}` === id) : undefined;
        if (!merge) perPart.set(id, changes);
        else {
          const members = merge.partIds.map((pid) => state.find((p) => p.id === pid)).filter((p) => !!p);
          for (const pm of fanOutEdit(merge, members, changes).perMember) perPart.set(pm.id, pm.changes);
        }
      }
      return state.map((p) => (perPart.has(p.id) ? { ...p, ...planPartUpdate(p, perPart.get(p.id)!, "ui").set } : p));
    };
  const [saved, ahead] = useSavedAhead(parts, sentParts, show);
  const [optimisticParts, addOptimistic] = useOptimistic(saved, show);
  // Merged listings replace their members with one row, where the first member was.
  const optimistic = useMemo(() => {
    if (!merges.length) return optimisticParts;
    const mergeOf = new Map(merges.flatMap((m) => m.partIds.map((id) => [id, m] as const)));
    const out: CardPart[] = [];
    for (const p of optimisticParts) {
      const merge = mergeOf.get(p.id);
      if (!merge) out.push(p);
      else if (merge.partIds[0] === p.id) {
        const members = merge.partIds.map((id) => optimisticParts.find((x) => x.id === id)).filter((x) => !!x);
        if (members.length) out.push(rowOfMerge(merge, members));
      }
    }
    // A merge whose first member is filtered out of `parts` still shows via another member.
    for (const merge of merges) {
      if (!optimisticParts.some((p) => p.id === merge.partIds[0])) {
        const members = merge.partIds.map((id) => optimisticParts.find((x) => x.id === id)).filter((x) => !!x);
        if (members.length) out.push(rowOfMerge(merge, members));
      }
    }
    return out;
  }, [optimisticParts, merges]);
  const [, startTransition] = useTransition();
  const savePart = usePartSave();

  // A failed save says which part, in a toast that stays until tapped: the old box at the top of
  // the page was off screen while you counted parts further down.
  function save(ids: string[], changes: PartChanges) {
    startTransition(async () => {
      addOptimistic({ ids, changes });
      const result = await savePart(ids, changes, ahead({ ids, changes }));
      if (result.error) {
        const part = ids.length === 1 ? parts.find((p) => p.id === ids[0]) : undefined;
        toast(`Couldn't save ${part ? partTitle(part) : `${ids.length} parts`}: ${result.error}`, true);
      }
    });
  }
  const saveFor = useById((id, changes: PartChanges) => save([id], changes));

  const { filters: kept, setFilters } = useFilters();
  // The boxes (GroupCards) already pick a type or a material, so a page with them has neither filter
  // (Harel, 2026-12-28). A material picked on the robot's All parts doesn't filter there either:
  // nothing on the page would say so.
  const boxes = !!mergeSystemId;
  const filters = useMemo(() => (boxes && kept.material ? { ...kept, material: "" } : kept), [boxes, kept]);
  const [type, setType] = useState<PartType>("all");
  const [groupKey, setGroupKey] = useState<string | null>(null);
  const [statuses, setStatuses] = useState<string[]>([]); // any of them (Harel, 2026-12-31)
  const [chosenMode, setMode] = useState<"bulk" | "merge" | "drawings" | "release" | "suggest" | "naming" | "setup" | AssemblyMode | null>(null);
  // Leaving Edit mode ends Bulk edit and Merge; Release works in both modes. Send to assembly and In
  // Robot are any team member's; Need spare an admin's (Harel, 2026-12-13).
  const assemblyMode = chosenMode === "assembly" || chosenMode === "inrobot";
  const mode =
    (chosenMode === "spare" ? canManage && spares : edit) || (chosenMode === "release" && canWork) || (assemblyMode && canWork) || (chosenMode === "drawings" && canDraw) || ((chosenMode === "suggest" || chosenMode === "setup") && canReview) || (chosenMode === "naming" && canDraw && !!naming)
      ? chosenMode
      : null;
  // Spare copies sit with their parts on the same pages: a part offers only the spares it lacks.
  const spareCopies = useMemo(() => {
    const out = new Map<string, SpareCopy[]>();
    for (const p of parts) if (p.spareOf) out.set(p.spareOf, [...(out.get(p.spareOf) ?? []), { quantity: p.quantity, inRobot: p.inRobot ?? 0 }]);
    return out;
  }, [parts]);
  // One object until something in it changes: every card reads it.
  const bom = useMemo(() => ({ inventory: inventoryNames, isAdmin, robotId, versions: versionTags, spares, spareCopies }), [inventoryNames, isAdmin, robotId, versionTags, spares, spareCopies]);
  // Send to assembly and In Robot show once some part is made (or bought) and on the shelf.
  const anyDone = useMemo(() => optimistic.some((p) => isDone(p) && !p.spareOf), [optimistic]);
  const selecting = mode !== null;
  const [plainSelected, setSelected] = useState<Set<string>>(new Set());
  // Naming (plan/part-naming.md): the page's taps add parts to the panel's open section, in order.
  const namingState = useNamingDraft(parts, naming, mode === "naming");
  const namingSet = useMemo(() => new Set(namingState.ids), [namingState.ids]);
  const selected = mode === "naming" ? namingSet : plainSelected;
  // A merged row stands for its parts.
  const partsOfRow = (id: string) => (isMergeId(id) ? (merges.find((m) => `${MERGE_PREFIX}${m.id}` === id)?.partIds ?? []) : [id]);
  useEscape(selecting, () => {
    setMode(null);
    setSelected(new Set());
  });

  // Every filter but the group cards; the cards are drawn from these parts, so a card counts
  // what the Type, process and status filters leave and an empty one hides. On a system page the
  // parts whose suggestion waits for review come first, each with its ✓ / ✕ (CardSuggest), instead
  // of a To review filter (Harel, 2026-12-17). The order is the one the page opened with: a part
  // approved or rejected stays where it is on screen until the page is left and opened again
  // (Harel, 2026-12-19). Parts waiting for QA come before those, with their QA button (Harel,
  // 2026-12-27: instead of a Ready QA section above the list).
  const [first] = useState(() => new Map(optimistic.map((p) => [p.id, p.qaParts?.length || computeStatus(p) === READY_FOR_QA ? 0 : p.review ? 1 : 2] as const).filter(([, place]) => place < 2)));
  // The Release line's pick (a system page, members who release): only the parts that were under
  // that count when it was pressed, so a part fixed meanwhile stays on screen.
  // Whoever sets the BOM up (CAD and admins) has "What's left" in its place (Harel, 2026-12-31).
  const guided = allowRelease && canWork && canDraw && canReview;
  const showRelease = allowRelease && canWork && !guided;
  const blockers = useMemo(() => (showRelease ? releaseBlockers(optimistic) : null), [showRelease, optimistic]);
  const [releasePick, setReleasePick] = useState<{ reason: ReleaseReason; ids: Set<string> } | null>(null);
  const pickRelease = (reason: ReleaseReason | null) => setReleasePick(reason && blockers ? { reason, ids: new Set(blockers[reason].map((p) => p.id)) } : null);
  const left = useMemo(() => (guided ? whatsLeft(optimisticParts, naming ?? null) : null), [guided, optimisticParts, naming]);
  // A step of it opened its tool with these rows: the page shows only them while that tool is on, so a
  // part fixed meanwhile stays on screen.
  const [stepPick, setStepPick] = useState<{ step: Step; ids: Set<string> } | null>(null);
  const stepOn: Step | null = mode === "release" ? "release" : mode === "drawings" ? "draw" : mode === "naming" ? "name" : mode === "setup" ? "setup" : null;
  // A number pressed on the robot dashboard's row: only those parts, until its chip is closed.
  const [sentTo, setSentTo] = useState<{ what: Manage; ids: Set<string> } | null>(null);
  const only = sentTo ? sentTo.ids : showRelease ? releasePick?.ids : stepPick && stepPick.step === stepOn && (stepOn === "draw" || stepOn === "release") ? stepPick.ids : undefined;
  const filtered = useMemo(() => {
    const list = optimistic.filter((p) => {
      if (only && !only.has(p.id)) return false;
      if (!matchesType(p, type)) return false;
      if (statuses.length && !statuses.includes(computeStatus(p))) return false;
      return matchesTopBar(p, filters) && matchesPills(p, filters);
    });
    const place = (p: CardPart): number => first.get(p.id) ?? 2;
    return mergeSystemId && first.size ? list.sort((a, b) => place(a) - place(b)) : list;
  }, [optimistic, filters, type, statuses, mergeSystemId, first, only]);
  // The group cards are a system page's (mergeSystemId), grouped by the parts' inventory items.
  const materials = useMaterials();
  const groups = useMemo(() => {
    if (!mergeSystemId) return [];
    const items = materials.flatMap((g) => g.items.map((i) => ({ id: i.id, name: i.name, category: g.id, raw: g.raw, specs: i.specs })));
    return groupParts(filtered, items);
  }, [mergeSystemId, materials, filtered]);
  const shown = useMemo(() => {
    // A picked group the other filters emptied (its card is gone) stops filtering.
    const group = groupKey ? findGroup(groups, groupKey) : undefined;
    if (!group) return filtered;
    const ids = new Set(group.parts.map((p) => p.id));
    return filtered.filter((p) => ids.has(p.id));
  }, [filtered, groups, groupKey]);
  // Cards and rows drawn so far: the first ones with the page, the rest right after (useProgressive).
  const drawn = useProgressive(shown.length);

  const toggle = (id: string) =>
    mode === "naming" ? partsOfRow(id).forEach((p) => namingState.pick(p)) : setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleFor = useById(toggle);

  // On a phone a long press on a part starts Bulk edit with that part picked (Harel, 2026-11-12);
  // taps then add more, as with the Bulk edit button.
  const hold = useLongPress<string>({
    enabled: edit && allowBulkEdit && view !== "kanban" && !selecting,
    find: (t, area) => holdTarget(t, area, '[id^="part-"]')?.id.slice("part-".length) ?? null,
    onHold: (id) => {
      setMode("bulk");
      setSelected(new Set([id]));
    },
  });

  // While selecting, a long press (or a mouse drag) draws a box; the rows it crosses are added
  // (Harel, 2026-11-17).
  const shownIds = useMemo(() => new Set(shown.map((p) => p.id)), [shown]);
  const boxRef = useBoxSelect({
    enabled: selecting && view !== "kanban",
    selector: '[id^="part-"]',
    keyOf: (el) => {
      const id = el.id.slice("part-".length);
      return shownIds.has(id) ? id : null;
    },
    onBox: (ids) => (mode === "naming" ? namingState.add(ids.flatMap(partsOfRow)) : setSelected((s) => new Set([...s, ...ids]))),
  });

  // Bulk edit picks parts in the page's 3D view too (Harel, 2026-11-10): the viewer is told which
  // parts are selected (a merged row as its members), and a click there toggles the part's row.
  const rowOf = useMemo(() => {
    const m = new Map<string, string>(optimistic.map((p) => [p.id, p.id]));
    for (const merge of merges) for (const id of merge.partIds) m.set(id, `${MERGE_PREFIX}${merge.id}`);
    return m;
  }, [optimistic, merges]);
  // The Set up window's pressed row, lit in the 3D view.
  const [setupLit, setSetupLit] = useState<string[]>([]);
  const bulkIds = useMemo(() => {
    if (mode === "naming") return namingState.ids;
    if (mode === "setup") return setupLit;
    if (mode !== "bulk") return null;
    return [...selected].flatMap((id) => (isMergeId(id) ? (merges.find((m) => `${MERGE_PREFIX}${m.id}` === id)?.partIds ?? []) : [id]));
  }, [mode, selected, merges, namingState.ids, setupLit]);
  // The Naming panel's pressed part or section, lit orange in the 3D view (Harel, 2026-12-20).
  const focusIds = mode === "naming" ? namingState.focusIds : mode === "setup" ? setupLit : null;
  const bulkRef = useRef<BulkSelectionDetail>({ ids: bulkIds, focus: focusIds });
  useEffect(() => {
    bulkRef.current = { ids: bulkIds, focus: focusIds };
    window.dispatchEvent(new CustomEvent<BulkSelectionDetail>(BULK_SELECTION_EVENT, { detail: bulkRef.current }));
  }, [bulkIds, focusIds]);
  useEffect(() => {
    const onAsk = () => window.dispatchEvent(new CustomEvent<BulkSelectionDetail>(BULK_SELECTION_EVENT, { detail: bulkRef.current }));
    window.addEventListener(BULK_ASK_EVENT, onAsk);
    return () => window.removeEventListener(BULK_ASK_EVENT, onAsk);
  }, []);
  // The 3D view's taps reach the panel's latest state (its open section changes).
  const namingPick = useRef(namingState);
  useEffect(() => {
    namingPick.current = namingState;
  });
  useEffect(() => {
    if (mode !== "bulk" && mode !== "naming") return;
    const onToggle = (e: Event) => {
      const { partId, set, ctrl } = (e as CustomEvent<BulkToggleDetail>).detail;
      if (mode === "naming") {
        // The window's picks (Harel, 2026-12-22): a tap adds and picks, again opens the part,
        // Ctrl takes it off the picks; a box picks; empty space drops them.
        const n = namingPick.current;
        if (partId === null) n.setFocus(null);
        else if (set === true) n.boxed([partId]);
        else if (set === false) n.unpick([partId]);
        else n.tap(partId, !!ctrl);
        return;
      }
      if (!partId) return;
      const row = rowOf.get(partId);
      if (!row) return;
      setSelected((s) => {
        const next = new Set(s);
        if (set === false || (set === undefined && next.has(row))) next.delete(row);
        else next.add(row);
        return next;
      });
    };
    window.addEventListener(BULK_TOGGLE_EVENT, onToggle);
    return () => window.removeEventListener(BULK_TOGGLE_EVENT, onToggle);
  }, [mode, rowOf]);
  // Leaving the page while selecting: the viewer goes back to its own picks.
  useEffect(() => () => void window.dispatchEvent(new CustomEvent<BulkSelectionDetail>(BULK_SELECTION_EVENT, { detail: { ids: null } })), []);

  const cards = (all: CardPart[], withSystem: boolean, budget = drawn) => {
    const list = budget < all.length ? all.slice(0, Math.max(0, budget)) : all;
    return view === "list" ? (
      <div className="hold-area">
      <PartList>
        {list.map((p) => (
          <PartListRow key={p.id} part={p} save={saveFor(p.id)} selected={selected.has(p.id)} onToggleSelect={selecting ? toggleFor(p.id) : undefined} />
        ))}
      </PartList>
      </div>
    ) : (
    <div className="card-grid hold-area">
      {list.map((p) => (
        <PartCard
          key={p.id}
          part={p}
          save={saveFor(p.id)}
          showSystem={withSystem}
          selected={selected.has(p.id)}
          onToggleSelect={selecting ? toggleFor(p.id) : undefined}
        />
      ))}
    </div>
    );
  };

  // The right-click menu (BomMenu.tsx): these tools left the toolbar (Harel, 2026-12-21). Picked on
  // a part card, the mode starts with that part picked.
  const [manualOpen, setManualOpen] = useState(false);
  const startMode = (m: "bulk" | "merge" | "drawings" | "release" | "suggest" | AssemblyMode, partId: string | null) => {
    setMode(m);
    setStepPick(null);
    setSelected(new Set(partId && shownIds.has(partId) ? [partId] : []));
  };
  // Which tools have something to do now. The toolbar shows only those (and the one that's on),
  // the right-click menu has them all (Harel, 2026-12-21: "it should be the useful features bar").
  const live = optimistic.filter((p) => !p.spareOf);
  const releaseUseful = !guided && live.some((p) => isUnreleased(p) && !missingFabSetup(p) && !unlinkedCots(p));
  const assemblyUseful = live.some((p) => isDone(p) && !p.assemblySentAt);
  const inRobotUseful = live.some((p) => isDone(p) && !isInRobot(p));
  const canDrawings = canDraw && !!mergeSystemId && view !== "kanban";
  const canNaming = !!naming && canDraw && view !== "kanban";
  const toggleMode = (m: NonNullable<typeof chosenMode>) => {
    setStepPick(null);
    setMode((cur) => (cur === m ? null : m));
  };
  const canRelease = allowRelease && canWork && view !== "kanban";
  const canSuggest = canReview && !!mergeSystemId && view !== "kanban";
  const canAssembly = canWork && anyDone && view !== "kanban";
  const canSpare = spares && canManage && view !== "kanban";
  const updated = versions?.update;
  const touched = useMemo(() => new Set(updated?.partIds ?? []), [updated]);
  const updateSetup = left?.setup.filter((p) => touched.has(p.id)).length ?? 0;
  const updateDraw = left?.draw.filter((p) => touched.has(p.id)).length ?? 0;
  const router = useRouter();
  const openSystem3d = () => {
    if (askOpen3d("system") || askOpen3d("robot")) return;
    if (robotId && mergeSystemId) router.push(`/robots/${robotId}/cad-review?system=${mergeSystemId}`);
  };
  const openRobot3d = () => {
    if (!askOpen3d("robot") && robotId) router.push(`/robots/${robotId}#3d`);
  };
  const menuItems: BomMenuItem[] = [
    ...(canRelease ? [{ key: "release", label: "Release", icon: "fab" as const, onPick: (id: string | null) => startMode("release", id) }] : []),
    ...(canSuggest ? [{ key: "suggest", label: "Suggest", icon: "spark" as const, onPick: (id: string | null) => startMode("suggest", id) }] : []),
    ...(canAssembly ? [{ key: "assembly", label: "Send to assembly", icon: "box" as const, onPick: (id: string | null) => startMode("assembly", id) }] : []),
    ...(canAssembly ? [{ key: "inrobot", label: "In Robot", icon: "bolt" as const, onPick: (id: string | null) => startMode("inrobot", id) }] : []),
    ...(canSpare ? [{ key: "spare", label: "Spare", icon: "gears" as const, onPick: (id: string | null) => startMode("spare", id) }] : []),
    ...(edit && allowBulkEdit && view !== "kanban" ? [{ key: "bulk", label: "Bulk edit", icon: "pencil" as const, section: true, onPick: (id: string | null) => startMode("bulk", id) }] : []),
    ...(edit && mergeSystemId && view !== "kanban" ? [{ key: "merge", label: "Merge parts", icon: "layers" as const, onPick: (id: string | null) => startMode("merge", id) }] : []),
    ...(canDrawings ? [{ key: "drawings", label: "Drawings", icon: "drawing" as const, ...(!!left?.draw.length && { hint: `${left.draw.length} to draw` }), onPick: (id: string | null) => startMode("drawings", id) }] : []),
    ...(canNaming ? [{ key: "naming", label: "Naming", icon: "list" as const, hint: left?.name.length ? `${left.name.length} to name` : "1690-yy-…", onPick: () => setMode("naming") }] : []),
    ...(edit && mergeSystemId ? [{ key: "manual", label: "Manual part", icon: "wrench" as const, onPick: () => setManualOpen(true) }] : []),
    ...(robotId && mergeSystemId && naming ? [{ key: "system3d", label: "Open system 3D", icon: "cube" as const, section: true, onPick: openSystem3d }] : []),
    ...(robotId ? [{ key: "robot3d", label: "Open robot 3D", icon: "cube" as const, section: !(mergeSystemId && naming), onPick: openRobot3d }] : []),
  ];
  const bomMenu = useBomMenu(menuItems);
  // Which shows first when room is short (lower first): the tool that's on, Approve, Type, the
  // tools with something to do, Status, Material / Process (Harel, 2026-12-21).
  const fitItems = [
    { key: "approve", prio: 1 },
    ...(boxes ? [] : [{ key: "type", prio: 2 }]),
    { key: "release", prio: mode === "release" ? 0 : 3 },
    { key: "assembly", prio: mode === "assembly" ? 0 : 5 },
    { key: "inrobot", prio: mode === "inrobot" ? 0 : 6 },
    { key: "spare", prio: 0 },
    { key: "status", prio: 9 },
    { key: "pills", prio: 10 },
  ];
  const { attach: fitRow, hidden: fitHidden } = useFitRow(fitItems);

  // All / COTS / In-house / In Factory as one dropdown, with each type's count (Harel, 2026-11-21).
  // Only on a page without the boxes.
  const typeCount = (t: PartType) => optimistic.filter((p) => matchesType(p, t)).length;
  const chipClass = (on: boolean) =>
    `press rounded-full border px-3 py-1 text-xs font-medium ${on ? "border-accent bg-accent text-white hover:text-white" : "border-line-strong text-fg-2 hover:border-accent/50 hover:bg-raised hover:text-fg"}`;

  const statusOptions = useMemo(
    () => STATUSES.filter((s) => role !== "build" || BUILD_STATUSES.includes(s.name) || NOTE_STATUSES.includes(s.name)).map((s) => ({ value: s.name, label: statusText(s.name) })),
    [role],
  );
  // What is on, as chips under the toolbar (ActiveFilters.tsx): the filters may be under ⋯.
  const chips: FilterChip[] = [
    ...(!boxes && type !== "all" ? [{ key: "type", label: `Type: ${TYPE_LABELS[type]}`, clear: () => setType("all") }] : []),
    ...(!boxes && filters.material ? [{ key: "material", label: filters.material, team: true, clear: () => setFilters({ material: "" }) }] : []),
    ...(filters.process ? [{ key: "process", label: getMachine(filters.process)?.name ?? "COTS", clear: () => setFilters({ process: "" }) }] : []),
    ...(sentTo ? [{ key: "sent", label: SHOWN_LABEL[sentTo.what], clear: () => setSentTo(null) }] : []),
    ...statuses.map((s) => ({ key: `status:${s}`, label: statusText(s), clear: () => setStatuses((l) => l.filter((x) => x !== s)) })),
  ];
  const filterOn = { type: !boxes && type !== "all", pills: !!(filters.process || (!boxes && filters.material)), status: statuses.length > 0 };
  const clearFilters = () => {
    setType("all");
    setStatuses([]);
    setGroupKey(null);
    setReleasePick(null);
    setSentTo(null);
    setFilters(boxes ? { process: "", q: "" } : { material: "", process: "", q: "" });
  };
  // A press on a step: its tool, with exactly the parts it counts (`among`: only these of them, the ones
  // the last update touched). The filters go, or they would hide some of the picked parts.
  const openStep = (step: Step, among?: ReadonlySet<string>) => {
    if (!left) return;
    if (stepOn === step && !among) {
      setMode(null);
      setSelected(new Set());
      return;
    }
    const list = among ? left[step].filter((p) => among.has(p.id)) : left[step];
    const rows = (of: CardPart[]) => new Set(of.map((p) => rowOf.get(p.id) ?? p.id));
    if (view === "kanban") setView("card");
    if (step === "setup") {
      setSelected(new Set());
      setStepPick({ step, ids: new Set(list.map((p) => p.id)) });
      return setMode("setup");
    }
    if (step === "name") {
      namingState.opensWith(list.map((p) => p.id));
      return setMode("naming");
    }
    clearFilters();
    setStepPick({ step, ids: rows(list) });
    // Drawings only waiting to be looked through are shown, not picked: there's nothing to make.
    setSelected(rows(step === "draw" ? list.filter(toMakeDrawing) : list));
    setMode(step === "draw" ? "drawings" : "release");
  };
  // "?show=draw" (the dashboard's rows): done once, then gone from the address, so Back or a reload
  // doesn't open it again.
  const asksFor = searchParams.get("show");
  const openAsked = useEffectEvent((what: string | null) => {
    const params = new URLSearchParams(searchParams);
    params.delete("show");
    window.history.replaceState(null, "", `${pathname}${params.size ? `?${params}` : ""}`);
    if (!isShow(what)) return;
    if ((STEPS as readonly string[]).includes(what)) {
      if (left?.[what as Step].length) openStep(what as Step);
      return;
    }
    clearFilters();
    const list = managing(optimisticParts, new Date().toISOString().slice(0, 10))[what as Manage];
    if (list.length) setSentTo({ what: what as Manage, ids: new Set(list.map((p) => rowOf.get(p.id) ?? p.id)) });
  });
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address asks once, and it's cleared
    if (asksFor && mergeSystemId) openAsked(asksFor);
  }, [asksFor, mergeSystemId]);
  // The toolbar's filters, as nodes: in the line while they fit, else at the top of the ⋯ menu.
  const filterNodes = {
    type: (
        <div className="flex gap-1.5">
          <Popover
            triggerClassName={chipClass(type !== "all")}
            trigger={
              <span className="tabular-nums">
                Type: {TYPE_LABELS[type]} <span className="opacity-70">{typeCount(type)}</span>
              </span>
            }
          >
            {(close) => (
              <OptionList
                options={(Object.keys(TYPE_LABELS) as PartType[]).map((t) => ({ value: t, label: TYPE_LABELS[t], hint: String(typeCount(t)) }))}
                value={type}
                placeholder="Search types…"
                onPick={(v) => {
                  setType((v as PartType | null) ?? "all");
                  close();
                }}
              />
            )}
          </Popover>
        </div>
    ),
    pills: <FilterPills parts={optimisticParts} material={!boxes} />,
    status: <StatusFilter options={statusOptions} value={statuses} onChange={setStatuses} className={chipClass(statuses.length > 0)} />,
  };
  const fitClass = (k: string) => (fitHidden.has(k) ? "hidden" : "shrink-0 empty:hidden");
  const toolbarFilters = {
    type: !boxes && <div data-fit="type" className={fitClass("type")}>{filterNodes.type}</div>,
    pills: <div data-fit="pills" className={fitClass("pills")}>{filterNodes.pills}</div>,
    status: <div data-fit="status" className={fitClass("status")}>{filterNodes.status}</div>,
  };
  // The filters that didn't fit, at the top of the ⋯ menu (the hidden tools are in it already).
  const hiddenFilters = (["type", "pills", "status"] as const).filter((k) => fitHidden.has(k) && !(boxes && k === "type"));
  const filterUnder = hiddenFilters.some((k) => filterOn[k]);
  const overflow = hiddenFilters.length ? <div className="flex flex-wrap items-center gap-2 p-1.5">{hiddenFilters.map((k) => <Fragment key={k}>{filterNodes[k]}</Fragment>)}</div> : null;

  return (
    <BomProvider value={bom}>
    {/* With the sticky toolbar, a card jumped to (#part-…) lands below both bars. */}
    <div className={`space-y-4 ${selecting ? "hold-area pb-20" : ""} ${stickyToolbar ? "[&_[id^=part-]]:scroll-mt-[calc(var(--topbar-h)+5rem)]" : ""}`} {...hold} onContextMenu={(e) => {
        // A long press (phones) owns its own menu; otherwise the BOM's right-click menu.
        hold.onContextMenu(e);
        if (!e.defaultPrevented) bomMenu.onContextMenu(e);
      }} ref={boxRef}>
      <div
        ref={fitRow}
        className={`flex flex-nowrap items-center gap-3 overflow-x-clip ${
          // Always one line (Harel, 2026-12-21): what doesn't fit goes under ⋯ (useFitRow). Sticks right
          // under the top bar (whatever its height); the strip bleeds into main's padding so cards scroll under it cleanly.
          stickyToolbar
            ? "sticky top-[var(--topbar-h)] z-10 -mx-4 border-b border-line bg-ink/95 px-4 py-2.5 backdrop-blur md:-mx-6 md:px-6"
            : ""
        }`}
      >
        {/* In the order they stand; which show depends on room (fitItems). */}
        <div data-fit="approve" className={fitClass("approve")}>
          {canReview && <ApproveButton parts={optimisticParts} />}
        </div>
        {toolbarFilters.type}
        {toolbarFilters.pills}
        {toolbarFilters.status}
        <div data-fit="release" className={fitClass("release")}>
          {canRelease && !guided && (releaseUseful || mode === "release") && (
            <button className={mode === "release" ? "btn-primary" : "btn"} onClick={() => toggleMode("release")}>
              Release
            </button>
          )}
        </div>
        <div data-fit="assembly" className={fitClass("assembly")}>
          {canAssembly && (assemblyUseful || mode === "assembly") && (
            <button className={mode === "assembly" ? "btn-primary" : "btn"} onClick={() => toggleMode("assembly")} title="Pick parts in stock to send to the robot's Assembly page">
              Send to assembly
            </button>
          )}
        </div>
        <div data-fit="inrobot" className={fitClass("inrobot")}>
          {canAssembly && (inRobotUseful || mode === "inrobot") && (
            <button className={mode === "inrobot" ? "btn-primary" : "btn"} onClick={() => toggleMode("inrobot")} title="Pick parts that are built into the robot">
              In Robot
            </button>
          )}
        </div>
        <div data-fit="spare" className={fitClass("spare")}>
          {canSpare && mode === "spare" && (
            <button className="btn-primary" onClick={() => toggleMode("spare")} title="Pick parts that need spares, and how many">
              Spare
            </button>
          )}
        </div>
        {/* ⋯ (the right-click menu, with whatever didn't fit) and Cards / List / Table / Kanban always
            show, at the line's right end (Harel, 2026-11-13). */}
        <div data-fit-end className="ml-auto flex shrink-0 items-center gap-2">
          {(menuItems.length > 0 || fitHidden.size > 0) && (
            <button type="button" className="btn relative px-2.5" aria-label={filterUnder ? "More tools, a filter is on" : "More tools"} title="More tools (or right-click the parts)" onClick={(e) => bomMenu.openFrom(e.currentTarget, overflow)}>
              <Icon name="more" className="h-4 w-4" />
              {/* A filter under ⋯ is on (Harel, 2026-12-31). */}
              {filterUnder && <span aria-hidden className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-accent" />}
            </button>
          )}
            <ViewPicker
              value={view}
              onChange={setView}
              options={(edit ? (["card", "list", "table", "kanban"] as const) : LOOKS).map((v) => ({ value: v, label: VIEW_LABELS[v] }))}
            />
        </div>
      </div>

      <FilterChips chips={chips} onClearAll={clearFilters} />

      {left && (
        <WhatsLeftLine
          left={left}
          steps={naming ? undefined : NO_NAMES}
          on={stepOn}
          onStep={(s) => openStep(s)}
          update={updated && (updateSetup || updateDraw || updated.onOrder) ? <UpdateLeft label={updated.label} setup={updateSetup} draw={updateDraw} onOrder={updated.onOrder} onStep={(s) => openStep(s, touched)} /> : undefined}
        />
      )}
      {blockers && <ReleaseLine blockers={blockers} picked={releasePick?.reason ?? null} onPick={pickRelease} />}

      {(groupKey || anySetUp(groups)) && <GroupCards groups={groups} picked={groupKey} onPick={setGroupKey} />}

      <SearchStrip />

      <div className="text-xs text-subtle tabular-nums">
        {shown.length === optimistic.length ? `${optimistic.length} parts` : `${shown.length} of ${optimistic.length} parts`}
      </div>

      {!shown.length && optimistic.length > 0 && (chips.length > 0 || !!groupKey || !!releasePick || !!filters.q.trim()) ? (
        <NoMatch onClear={clearFilters} />
      ) : view === "table" ? (
        <TableView parts={shown} saveFor={saveFor} showSystem={showSystem} selection={selecting ? { ids: selected, toggle } : undefined} />
      ) : view === "kanban" ? (
        <Suspense fallback={LOADING}>
          <KanbanView parts={shown} saveFor={saveFor} showSystem={showSystem} />
        </Suspense>
      ) : groupBySystem ? (
        <div className="space-y-3">
          {bySystem(shown).map(([name, group], i, groups) => (
            <details key={name} open className="group/sys">
              <summary className="press flex cursor-pointer list-none items-center gap-2 py-1 text-sm font-semibold text-fg-2 hover:text-fg">
                <span className="-m-1 inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-raised">
                  <Icon name="chevron" className="h-4.5 w-4.5 transition-transform group-open/sys:rotate-90" />
                </span>
                {name}
                <span className="text-xs font-normal text-subtle tabular-nums">{group.length}</span>
              </summary>
              <div className="mt-2">{cards(group, false, drawn - groups.slice(0, i).reduce((n, [, g]) => n + g.length, 0))}</div>
            </details>
          ))}
        </div>
      ) : (
        cards(shown, showSystem)
      )}

      {bomMenu.menu}
      {mergeSystemId && edit && <ManualPartDialog systemId={mergeSystemId} open={manualOpen} onClose={() => setManualOpen(false)} />}
      {mode === "naming" && naming && (
        <Suspense fallback={null}>
          <NamingPanel parts={optimisticParts} setup={naming} state={namingState} onClose={() => setMode(null)} />
        </Suspense>
      )}
      {mode === "setup" && left && (
        <Suspense fallback={null}>
          <SetUpWindow parts={stepPick?.step === "setup" ? left.setup.filter((p) => stepPick.ids.has(p.id)) : left.setup} onLight={setSetupLit} onClose={() => setMode(null)} />
        </Suspense>
      )}
      {mode === "bulk" && (
        <BulkEditBar
          count={selected.size}
          total={shown.length}
          onApply={(changes) => save([...selected], changes)}
          onSelectAll={() => setSelected(new Set(shown.map((p) => p.id)))}
          onDone={() => {
            setMode(null);
            setSelected(new Set());
          }}
        />
      )}
      {mode === "release" && (
        <ReleaseBar
          count={selected.size}
          selected={shown.filter((p) => selected.has(p.id))}
          total={shown.filter(isUnreleased).length}
          onRelease={(ids) => {
            // The server too releases only parts not released yet (audit 2026-11-25, BOM-4).
            save(ids, { status: RELEASED_STATUS, ifUnreleased: true });
            setMode(null);
            setSelected(new Set());
          }}
          onRemove={(id) => setSelected((s) => new Set([...s].filter((x) => x !== id)))}
          // Only the parts still to release (Harel, 2026-12-25).
          onSelectAll={() => setSelected(new Set(shown.filter(isUnreleased).map((p) => p.id)))}
          onDone={() => {
            setMode(null);
            setSelected(new Set());
          }}
        />
      )}
      {(mode === "assembly" || mode === "inrobot" || mode === "spare") && (
        <AssemblyBar
          mode={mode}
          selected={optimisticParts.filter((p) => selected.has(rowOf.get(p.id) ?? p.id))}
          total={shown.length}
          onApply={(ids, changes) => {
            save(ids, changes);
            setMode(null);
            setSelected(new Set());
          }}
          onSelectAll={() => setSelected(new Set(shown.map((p) => p.id)))}
          onDone={() => {
            setMode(null);
            setSelected(new Set());
          }}
        />
      )}
      {mode === "suggest" && mergeSystemId && (
        <SuggestBar
          selected={shown.filter((p) => selected.has(p.id))}
          total={shown.length}
          onSelectAll={() => setSelected(new Set(shown.map((p) => p.id)))}
          onSelectUndefined={() => setSelected(new Set(shown.filter((p) => p.classification === "undefined").map((p) => p.id)))}
          onClear={() => setSelected(new Set())}
          onDone={() => {
            setMode(null);
            setSelected(new Set());
          }}
        />
      )}
      {mode === "merge" && mergeSystemId && (
        <MergeBar
          systemId={mergeSystemId}
          selected={optimistic.filter((p) => selected.has(p.id))}
          onDone={() => {
            setMode(null);
            setSelected(new Set());
          }}
        />
      )}
      {mode === "drawings" && mergeSystemId && (
        <DrawingsBar
          systemId={mergeSystemId}
          selected={shown.filter((p) => selected.has(p.id))}
          outdated={shown.filter((p) => p.drawingOutdated)}
          total={shown.length}
          onSelectAll={() => setSelected(new Set(shown.map((p) => p.id)))}
          onDone={() => {
            setMode(null);
            setSelected(new Set());
          }}
        />
      )}
    </div>
    </BomProvider>
  );
}
