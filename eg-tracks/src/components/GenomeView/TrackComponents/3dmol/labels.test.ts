import { afterEach, expect, it, vi } from "vitest";
import ChromosomeInterval from "../../../../models/ChromosomeInterval";
import ThreedmolContainer from "./ThreedmolContainer";

afterEach(() => vi.unstubAllGlobals());

it("queues labels until atoms arrive and redraws only visible models without external anchors", () => {
  vi.stubGlobal("window", { $3Dmol: { builtinColorSchemes: {} } });
  const view = new ThreedmolContainer({} as ConstructorParameters<typeof ThreedmolContainer>[0]);
  // Run the component's state callbacks synchronously without a WebGL context.
  view.setState = (update, done) => {
    Object.assign(view.state, update);
    done?.();
  };
  const model = { hide: vi.fn() };
  view.model = view.model2 = { paternal: model };
  const addLabel = vi.fn();
  view.viewer = {
    render: vi.fn(), addLabel, addSphere: vi.fn(), addArrow: vi.fn(),
    removeShape: vi.fn(), removeLabel: vi.fn(),
  };
  view.viewer2 = { render: vi.fn() };
  const rows = [{ label: "test", locus: new ChromosomeInterval("chr1", 10, 20) }];
  view.setState({ resolution: 100, labelStyle: "shape" });
  view.addLabelFile("shapes.txt", rows);
  view.setState({ labelStyle: "arrow" });
  view.addLabelFile("arrows.txt", rows);
  view.redrawLabels();
  expect(addLabel).not.toHaveBeenCalled();
  expect(view.viewer.addArrow).not.toHaveBeenCalled();

  const atom = (x: number) => ({ chain: "chr1", x, y: 0, z: 0, properties: { start: 0 } });
  view.atomData = { 100: { maternal: [atom(1)], paternal: [atom(2)] } };
  view.setState({ modelDisplayConfig: { maternal: true, paternal: true } });
  view.redrawLabels();
  expect(view.shapes).toHaveLength(2);
  expect(view.arrows).toHaveLength(2);
  view.toggleModelDisplay("paternal");
  expect(view.shapes).toHaveLength(1);
  expect(view.arrows).toHaveLength(1);
  const atomPosition = { x: 1, y: 0, z: 0 };
  expect(addLabel).toHaveBeenLastCalledWith("test", expect.objectContaining({ position: atomPosition }));
  expect(view.viewer.addArrow).toHaveBeenLastCalledWith(expect.objectContaining({ end: atomPosition }));
});
