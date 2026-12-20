import { expect, it } from "vitest";
import { Actions, Model, TabNode } from "flexlayout-react";
import TrackModel from "./TrackModel";
import { BROWSER, IMAGE, fitFloatingPanels, linkedLayout, revealImage, syncPanels, tabId, toggleFloat } from "./layoutUtils";

const structure = (id: number | string, name = "Cell") =>
  new TrackModel({ type: "g3d", name, id, url: "https://example.org/example.g3d" });
const first = structure(1);
const second = structure("1");

it("matches Figure 1 on desktop and stacks the views on a narrow screen", () => {
  const model = linkedLayout("hg19", [first], true, false);
  expect(model.getNodeById(BROWSER)?.isCloseable()).toBe(false);
  const [browser, right] = model.getRootRow()!.getChildren();
  expect(browser.getChildren()[0].getId()).toBe(BROWSER);
  expect(right.getChildren().map(node => node.getChildren()[0].getId())).toEqual([tabId(first), IMAGE]);
  const phone = linkedLayout("hg19", [first], true, true);
  expect(phone.isRootOrientationVertical()).toBe(true);
  expect(phone.getNodeById(IMAGE)?.getParent()).toBe(phone.getNodeById(tabId(first))?.getParent());
  revealImage(phone);
  expect(phone.getActiveTabset()?.getSelectedNode()?.getId()).toBe(IMAGE);
});

it("keeps the resized split, tabs and tracks when floating and docking", () => {
  const model = linkedLayout("hg19", [first], false, false);
  const root = model.getRootRow()!;
  model.doAction(Actions.adjustWeights(root.getId(), [70, 30]));
  const tab = model.getNodeById(tabId(first)) as TabNode;
  model.doAction(Actions.maximizeToggle(tab.getParent()!.getId()));
  toggleFloat(model, tab, 1280, 720);
  expect(model.getMaximizedTabset()).toBeUndefined();
  expect(tab.getLayoutId()).not.toBe(Model.MAIN_LAYOUT_ID);
  expect(root.getChildren()).toHaveLength(1);
  syncPanels(model, [structure(1, "Renamed")], false);
  expect(tab.getName()).toBe("Renamed");
  toggleFloat(model, tab, 1280, 720);
  expect(tab.getLayoutId()).toBe(Model.MAIN_LAYOUT_ID);
  expect(model.getNodeById(tabId(first))).toBe(tab);
  expect(root.toJson().children?.map(node => node.weight)).toEqual([70, 30]);
});

it("keeps changes made while floating and removes closed tracks from every layout", () => {
  const model = linkedLayout("hg19", [first], false, false);
  const tab = model.getNodeById(tabId(first)) as TabNode;
  toggleFloat(model, tab, 900, 500);
  syncPanels(model, [first, second], true);
  const other = model.getNodeById(tabId(second));
  expect(other).toBeDefined();
  expect(other).not.toBe(tab);
  toggleFloat(model, tab, 900, 500);
  expect(model.getNodeById(tabId(second))).toBe(other);
  expect(model.getNodeById(IMAGE)).toBeDefined();
  toggleFloat(model, tab, 900, 500);
  syncPanels(model, [second], false);
  expect(model.getNodeById(tabId(first))).toBeUndefined();
  expect(model.getNodeById(IMAGE)).toBeUndefined();
  expect(model.getNodeById(tabId(second))).toBe(other);
  expect(JSON.stringify(model.toJson())).not.toContain(first.url);
});

it("keeps a floating panel in bounds after docking a tool without changing its identity", () => {
  const model = linkedLayout("hg19", [first], false, false);
  const tab = model.getNodeById(tabId(first)) as TabNode;
  toggleFloat(model, tab, 1400, 800);
  expect(fitFloatingPanels(model, 1400, 800)).toBe(model);
  const fitted = fitFloatingPanels(model, 620, 400);
  expect(fitted).not.toBe(model);
  const id = tab.getLayoutId();
  const rect = fitted.toJson().subLayouts![id].rect!;
  expect(rect.x + rect.width).toBeLessThanOrEqual(620);
  expect(rect.y + rect.height).toBeLessThanOrEqual(400);
  expect(fitted.getNodeById(tabId(first))?.getLayoutId()).toBe(id);
  expect(fitFloatingPanels(fitted, 620, 400)).toBe(fitted);
});
