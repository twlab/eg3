import {
  Actions, DockLocation, Model, Rect, TabNode, TabSetNode, type IJsonModel, type IJsonTabNode, type IJsonTabSetNode,
} from "flexlayout-react";
import type TrackModel from "./TrackModel";

export const BROWSER = "browser";
export const IMAGE = "microscopy";
export const tabId = (track: TrackModel) => `structure-${typeof track.id}-${track.id}`;

export function structureTab(track: TrackModel): IJsonTabNode {
  return { type: "tab", id: tabId(track), name: track.getDisplayLabel(), component: "g3d" };
}
const imageTab: IJsonTabNode = { type: "tab", id: IMAGE, name: "Microscopy", component: IMAGE };

function panel(tabs: IJsonTabNode[], weight = 100): IJsonTabSetNode {
  return { type: "tabset", weight, children: tabs };
}

// The Figure 1 arrangement places microscopy below the structure. Extra
// structures share the top pane when there isn't room for another row.
export function linkedLayout(
  genome: string, structures: TrackModel[], image: boolean, narrow: boolean, previous?: Model,
) {
  const browser = panel([{
    type: "tab", id: BROWSER, name: `Genome · ${genome}`, component: BROWSER, enableClose: false,
  }], narrow ? 49 : 58);
  const tabs = structures.map(structureTab);
  const side: IJsonTabSetNode[] = [];
  if (tabs.length === 2 && !image && !narrow) side.push(...tabs.map(tab => panel([tab])));
  else if (tabs.length) side.push(panel(tabs, 62));
  if (image && narrow && side.length) side[0].children!.push(imageTab);
  else if (image) side.push(panel([imageTab], 38));
  const weight = narrow ? 51 : 42;
  return createLayout({
    global: {
      rootOrientationVertical: narrow,
      tabSetMinWidth: 200, tabSetMinHeight: 120, tabEnableScrollbars: false,
    },
    layout: {
      type: "row",
      children: [browser, side.length === 1
        ? { ...side[0], weight }
        : { type: "row", weight, children: side }],
    },
  }, previous);
}

function createLayout(json: IJsonModel, previous?: Model) {
  const model = Model.fromJson(json, previous);
  // Keep a home for docking, even if the user drags a whole group of tabs.
  model.setOnAllowDrop((drag, drop) => drop.node.getLayoutId() === Model.MAIN_LAYOUT_ID ||
    !(drag.getId() === BROWSER || drag.getChildren().some(child => child.getId() === BROWSER)));
  return model;
}

// FlexLayout constrains floats during a drag. Pinning another tool can
// shrink the host afterwards, putting the Dock button outside its bounds.
export function fitFloatingPanels(model: Model, width: number, height: number) {
  const json = model.toJson();
  const bounds = new Rect(0, 0, width, height);
  let changed = false;
  for (const panel of Object.values(json.subLayouts ?? {})) {
    if (panel.type !== "float" || !panel.rect) continue;
    const old = Rect.fromJson(panel.rect);
    const rect = old.clone();
    rect.clamp(bounds);
    if (!rect.equals(old)) {
      panel.rect = rect.toJson();
      changed = true;
    }
  }
  return changed ? createLayout(json, model) : model;
}

function restore(model: Model) {
  const maximized = model.getMaximizedTabset();
  if (maximized) model.doAction(Actions.maximizeToggle(maximized.getId()));
}

function placement(model: Model, id: string) {
  const browser = model.getNodeById(BROWSER)!.getParent()!;
  const vertical = model.isRootOrientationVertical();
  let target = browser;
  let location = vertical ? DockLocation.BOTTOM : DockLocation.RIGHT;
  model.visitLayoutNodes(Model.MAIN_LAYOUT_ID, node => {
    if (!(node instanceof TabNode) || node.getParent() === browser || target !== browser) return;
    target = node.getParent()!;
    if (vertical) location = DockLocation.CENTER;
    else if (node.getId() === IMAGE) location = DockLocation.TOP;
    else location = id === IMAGE ? DockLocation.BOTTOM : DockLocation.CENTER;
  });
  return { target: target.getId(), location };
}

// Reconcile membership without recreating the layout on a track edit. A model
// holds tab identities only. Files and the current region stay in React.
export function syncPanels(model: Model, structures: TrackModel[], image: boolean) {
  const wanted = structures.map(structureTab);
  if (image) wanted.push(imageTab);
  const removed: string[] = [];
  model.visitNodes(node => {
    if (node instanceof TabNode && node.getId() !== BROWSER && !wanted.some(tab => tab.id === node.getId())) {
      removed.push(node.getId());
    }
  });
  for (const id of removed) model.doAction(Actions.deleteTab(id));
  for (const tab of wanted) {
    const current = model.getNodeById(tab.id!);
    if (!current) {
      restore(model);
      const { target, location } = placement(model, tab.id!);
      model.doAction(Actions.addTab(tab, target, location, -1, true));
    } else if (current instanceof TabNode && current.getName() !== tab.name) {
      model.doAction(Actions.renameTab(current.getId(), tab.name!));
    }
  }
}

export function revealImage(model: Model) {
  restore(model);
  model.doAction(Actions.selectTab(IMAGE));
}

export function toggleFloat(model: Model, tab: TabNode, width: number, height: number) {
  restore(model);
  const id = tab.getId();
  const data = tab.getExtraData();
  const root = model.getRootRow()!;
  const groups = root.getChildren();
  if (tab.getLayoutId() !== Model.MAIN_LAYOUT_ID) {
    const { target, location } = placement(model, id);
    // Retain a resized two-pane split. A new track may have arrived while
    // floating, in which case dock alongside it without replacing its layout.
    const split = groups.length === 1 && data.split;
    const before = model.isRootOrientationVertical() ? DockLocation.TOP : DockLocation.LEFT;
    model.doAction(Actions.moveNode(id, target, split?.first ? before : location, -1, true));
    if (split) model.doAction(Actions.adjustWeights(root.getId(), split.weights));
    delete data.split;
    return;
  }
  data.split = groups.length === 2 && groups.every(group =>
    group instanceof TabSetNode && group.getChildren().length === 1)
    ? { first: groups[0] === tab.getParent(), weights: groups.map(group => (group as TabSetNode).getWeight()) }
    : undefined;
  model.doAction(Actions.popoutTab(id, "float"));
  const w = Math.min(Math.max(Math.round(width * 0.4), 400), width - 20);
  const h = Math.min(Math.max(Math.round(height * 0.7), 320), height - 20);
  model.doAction(Actions.moveFloat(tab.getLayoutId(), new Rect(width - w - 10, height - h - 10, w, h)));
}
