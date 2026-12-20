import { expect, it } from "vitest";
import { restoreHiddenRows } from "./browserFeatures";

it("keeps unsupported tracks in place when editing a session in the basic browser", () => {
  const hidden = [{ track: "3D", index: 0 }, { track: "animation", index: 2 }];
  const visible = ["edited gene", "signal"];
  expect(restoreHiddenRows(visible, hidden)).toEqual(["3D", "edited gene", "animation", "signal"]);
  expect(visible).toEqual(["edited gene", "signal"]);
  expect(restoreHiddenRows([], hidden)).toEqual(["3D", "animation"]);
});
