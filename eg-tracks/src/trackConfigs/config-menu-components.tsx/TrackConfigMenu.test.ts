import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import ConfigMenuComponent from "./TrackConfigMenu";

// Keep the menu test independent of browser-only data and rendering modules.
vi.mock("../config-menu-models.tsx/getTrackConfig", () => ({ getTrackConfig: () => ({}) }));

function renderMenu(...tracks: Array<{ type: string; flip?: boolean }>) {
  return renderToStaticMarkup(createElement(ConfigMenuComponent, {
    menuData: {
      viewportX: 100,
      viewportY: 100,
      tracks,
      items: [],
      configOptions: tracks.map((_, trackId) => ({ trackId })),
    },
  }));
}

it("renders Flip vertically as a labeled checkbox reflecting the track model", () => {
  const flipped = renderMenu({ type: "bed", flip: true });
  const label = flipped.match(/<label for="([^"]+)">Flip vertically<\/label>/);
  expect(label).toBeTruthy();
  expect(flipped).toContain(`id="${label![1]}"`);
  expect(flipped).toMatch(/<input [^>]*type="checkbox"[^>]*checked/);
  expect(renderMenu({ type: "bed" })).not.toContain("checked");
});

it("offers Reload track for a single data row", () => {
  expect(renderMenu({ type: "bed" })).toContain("Reload track");
  expect(renderMenu({ type: "ruler" })).not.toContain("Reload track");
  const mixed = renderMenu({ type: "bed", flip: true }, { type: "bed" });
  expect(mixed).not.toContain("checked");
  expect(mixed).not.toContain("Reload track");
});
