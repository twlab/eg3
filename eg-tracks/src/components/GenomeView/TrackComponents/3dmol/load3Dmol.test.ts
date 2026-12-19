import { afterEach, expect, it, vi } from "vitest";
import { load3Dmol } from "./load3Dmol";

function setup(standalone: boolean) {
  const scripts: HTMLScriptElement[] = [];
  const host: { $3Dmol?: { createViewer?: () => void } } = {};
  vi.stubGlobal("window", host);
  vi.stubGlobal("document", {
    body: { hasAttribute: (name: string) => standalone && name === "data-eg3-standalone" },
    head: { appendChild: (script: HTMLScriptElement) => scripts.push(script) },
    createElement: () => ({ remove: vi.fn() }),
  });
  return { scripts, host };
}

afterEach(() => vi.unstubAllGlobals());

it("uses the embedding page's 3Dmol and never guesses a script URL there", async () => {
  const { scripts, host } = setup(false);
  await expect(load3Dmol()).rejects.toThrow("embedding page");
  host.$3Dmol = { createViewer: vi.fn() };
  await load3Dmol();
  expect(scripts).toHaveLength(0);
});

it("shares a single standalone download across simultaneous panels and reuses it", async () => {
  const { scripts, host } = setup(true);
  const first = load3Dmol();
  const second = load3Dmol();
  expect(scripts).toHaveLength(1);
  expect(scripts[0].src).toBe(import.meta.env.BASE_URL + "3Dmol-min.js");
  expect(scripts[0].async).toBe(true);
  host.$3Dmol = { createViewer: vi.fn() };
  scripts[0].onload!(new Event("load"));
  await Promise.all([first, second]);
  await load3Dmol();
  expect(scripts).toHaveLength(1);
});

it.each(["error", "missing API"])("allows retry after %s", async failure => {
  const { scripts, host } = setup(true);
  const first = load3Dmol();
  if (failure === "error") {
    scripts[0].onerror!(new Event("error"));
  } else {
    host.$3Dmol = {};
    scripts[0].onload!(new Event("load"));
  }
  await expect(first).rejects.toThrow("Could not load 3Dmol");
  expect(scripts[0].remove).toHaveBeenCalledOnce();

  const retry = load3Dmol();
  expect(scripts).toHaveLength(2);
  host.$3Dmol = { createViewer: vi.fn() };
  scripts[1].onload!(new Event("load"));
  await retry;
});
