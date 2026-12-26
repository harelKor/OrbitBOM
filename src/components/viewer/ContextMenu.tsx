"use client";

import { PopupMenu, type MenuItem } from "@/components/ui/PopupMenu";
import type { MenuTarget } from "./picking";
import type { Gone, SceneTools } from "./types";

// A page's own items (Open part, Open system, Add comment here), for the parts the menu is on.
export type { MenuItem };

// A direction in Onshape's Z-up model frame, in the scene's Y-up frame (the model is turned -90°
// about X): what the camera's `look` takes.
const sceneDir = ([x, y, z]: [number, number, number]): [number, number, number] => [x, z, -y];
// `here`: the copy under the pointer: its subsystem group, and picking just the edge, corner or face there.
export type PageMenu = (keys: string[], here?: { g: number | undefined; pick: () => void }) => MenuItem[];

// The 3D view's right-click / long-press menu, like Onshape's: on the part under the pointer (or
// every picked part when it's one of them), else on the view. No Select other (Harel, 2026-11-17).
// The menu itself (placing, closing, keys) is the app's PopupMenu.
export function ContextMenu({
  at,
  tools,
  hideCopy,
  names,
  page,
  onClose,
}: {
  at: MenuTarget;
  tools: SceneTools;
  hideCopy: (g: Gone) => void;
  names?: Map<string, string>;
  page?: PageMenu;
  onClose: () => void;
}) {
  const { keys, under, isolated } = at;
  const one = keys.length === 1 ? keys[0] : null;
  const name = (k: string) => names?.get(k) ?? "Placed in CAD, not on the BOM";
  const clear = keys.length > 0 && keys.every((k) => tools.isClear(k));

  const groups: MenuItem[][] = [];
  if (keys.length) {
    // Hide: the copy under the pointer (like Y), or every picked part's copies.
    const copy = one && under?.key === one ? under : null;
    const shownOthers = copy ? at.copies - 1 - at.hiddenCopies : 0;
    groups.push([
      { label: copy ? "Hide" : `Hide ${keys.length} parts`, run: () => (copy ? hideCopy(copy) : keys.forEach((k) => tools.hideKey(k))) },
      // Onshape's instance items, for a part placed more than once.
      ...(copy && at.copies > 1 ? [{ label: `Hide all ${at.copies} instances`, run: () => tools.hideKey(copy.key) }] : []),
      ...(copy && shownOthers > 0 ? [{ label: "Hide other instances", run: () => tools.hideOthers(copy) }] : []),
      ...(copy && at.hiddenCopies > 0 ? [{ label: "Show other instances", run: () => tools.showOthers(copy) }] : []),
      // Onshape's items, without Hide others and Zoom to (Harel, 2026-11-11). Isolate shows only
      // these parts; the ghosts come from the isolate popup's slider (IsolatePopup).
      { label: "Isolate", run: () => tools.isolate(keys) },
      { label: clear ? "Make opaque" : "Make transparent", run: () => tools.setClear(keys, !clear) },
      // Onshape's Move (triad): the copy under the pointer, or every picked part's shown copies (S7).
      // Move takes what's grouped or fastened with it, like Onshape (plan/cad-mates.md).
      // Move takes the picked part copies (the one under the pointer when it isn't picked) (Harel, 2026-11-18).
      {
        label: "Move",
        run: () => {
          const picked = tools.pickedCopies();
          const here = under ? { m: under.m, i: under.i } : null;
          tools.moveParts(here && !picked.some((p) => p.m === here.m && p.i === here.i) ? [here] : picked.length ? picked : keys, true);
        },
      },
      ...(copy && tools.groupOf(copy).length > 1 ? [{ label: "Select group", run: () => tools.selectGroup(copy) }] : []),
      // View normal to looks straight at the flat face under the pointer (N), like Onshape's menu.
      ...(at.face ? [{ label: "View normal to", run: () => tools.look(sceneDir(at.face!.normal)) }] : []),
      // On a round face: along its axis, as Onshape does.
      ...(at.axis ? [{ label: "View normal to", run: () => tools.look(sceneDir(at.axis!)) }] : []),
    ]);
    const own = page?.(keys, under ? { g: tools.groupAt(under.m), pick: () => tools.pickOnly(at.pick ?? { m: under.m, i: under.i }) } : undefined) ?? [];
    if (own.length) groups.push(own);
  }
  const view: MenuItem[] = [];
  if (at.hidden || isolated) view.push({ label: "Show all", run: () => tools.showAll() });
  // An assembly step's parts that go in later, as ghosts (GhostsPopup; Harel, 2026-12-26).
  if (tools.anyLeftOut() && !isolated) view.push({ label: "Ghosts", run: () => tools.setLeftOutGhosts(0.4) });
  // The section, always offered, on a part or on empty space (Harel, 2026-11-11), with the same
  // calls as the view cube's menu: Section view cuts on the flat face under the pointer, else
  // opens the panel on the default plane; with a section on, Edit and Turn off instead.
  if (tools.sectionNow())
    view.push({ label: "Edit section view", run: () => tools.sectionEdit() }, { label: "Turn off section view", run: () => tools.sectionShow(false) });
  // On a round face: a plane through its axis, cutting it lengthwise, like Onshape's (Harel, 2026-11-11).
  else view.push({ label: "Section view", run: () => (at.face ? tools.sectionFromFace(at.face.point, at.face.normal) : at.round ? tools.sectionFromRound(at.round) : tools.sectionShow(true)) });
  // Onshape's exploded view, on empty space (S7).
  if (!keys.length) view.push({ label: "Exploded view", run: () => tools.explodeShow(true) });
  // Show and Hide sketches on empty space, both listed as Onshape lists them (Harel, 2026-11-13),
  // when the model has Geometry sketches; the same as Shift+H.
  if (!keys.length && tools.hasSketches())
    view.push({ label: "Show sketches", run: () => tools.showSketches(true) }, { label: "Hide sketches", run: () => tools.showSketches(false) });
  groups.push(view);

  return <PopupMenu x={at.x} y={at.y} label={one ? name(one) : keys.length ? `${keys.length} parts` : "View"} title={keys.length ? (one ? name(one) : `${keys.length} picked parts`) : undefined} groups={groups} onClose={onClose} />;
}
