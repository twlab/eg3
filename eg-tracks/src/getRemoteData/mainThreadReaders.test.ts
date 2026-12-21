import { expect, it } from "vitest";
import { mainThreadReaders, needsMainThread } from "./mainThreadReaders";

it("routes every main-thread reader and composites containing one to the page", () => {
  for (const type of Object.keys(mainThreadReaders)) {
    expect(needsMainThread({ type })).toBe(true);
    expect(needsMainThread({ type: "dynamic", tracks: [{ type: "bed" }, { type }] })).toBe(true);
  }
  expect(needsMainThread({ type: "dynamichic" })).toBe(true);
  expect(needsMainThread({ type: "matplot", tracks: [{ type: "bigwig" }] })).toBe(false);
  expect(needsMainThread({ type: "refbed" })).toBe(false);
});
