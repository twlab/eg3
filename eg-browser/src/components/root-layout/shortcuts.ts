import { Tool } from "wuepgg3-track";

export const shortcuts = [
  { keys: ["H", "D"], tool: Tool.Drag, label: "Drag" },
  { keys: ["R", "S"], tool: Tool.Reorder, label: "Reorder" },
  { keys: ["M"], tool: Tool.Zoom, label: "Select zoom region" },
  { keys: ["N"], tool: Tool.Highlight, label: "Highlight" },
  { keys: ["G"], tool: Tool.ReorderMany, label: "Reorder many" },
  { keys: ["U"], tool: Tool.highlightMenu, label: "Highlight list" },
  { keys: ["Z"], tool: Tool.PanLeft, label: "Pan left" },
  { keys: ["X"], tool: Tool.PanRight, label: "Pan right" },
  { keys: ["I"], tool: Tool.ZoomInOneFold, label: "Zoom in" },
  { keys: ["O"], tool: Tool.ZoomOutOneFold, label: "Zoom out" },
];

export function shortcutTool(event: KeyboardEvent) {
  if (
    !event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.defaultPrevented ||
    event.isComposing ||
    event.getModifierState("AltGraph")
  )
    return;
  if (
    event.target instanceof HTMLElement &&
    (event.target.isContentEditable ||
      event.target.closest("input, textarea, select, [role=textbox]"))
  )
    return;

  // Option on macOS often produces a symbol instead of the key's letter.
  const key = /^[a-z]$/i.test(event.key)
    ? event.key.toUpperCase()
    : event.code.replace(/^Key/, "");
  return shortcuts.find((shortcut) => shortcut.keys.includes(key))?.tool;
}
