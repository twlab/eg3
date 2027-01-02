import { useId } from "react";
import { ArrowsRightLeftIcon, CursorArrowRaysIcon, MagnifyingGlassPlusIcon, QuestionMarkCircleIcon, XMarkIcon } from "@heroicons/react/24/outline";
import "./NavigationHelp.css";

const guide = "https://epgg.github.io/use-the-browser/apps#navigate-from-either-view";

export function VideoGuides() {
  return <a href="https://www.youtube.com/playlist?list=PLURp6cXW8gkc"
    target="_blank" rel="noopener noreferrer">Video guides</a>;
}

export default function NavigationHelp() {
  const id = useId();
  const hint = <>
    <span className="eg-nav-short">Navigation</span>
    <span className="eg-nav-gestures">Drag to pan · Wheel to zoom</span>
    <QuestionMarkCircleIcon width={17} aria-hidden="true" />
  </>;
  if (!("showPopover" in HTMLElement.prototype)) {
    return <a className="eg-panel-icon eg-nav-help" href={guide} target="_blank" rel="noopener noreferrer"
      aria-label="Pangenome navigation">{hint}</a>;
  }
  return <>
    <button type="button" className="eg-panel-icon eg-nav-help" popoverTarget={id}
      aria-label="Pangenome navigation" title="Pangenome navigation" aria-haspopup="dialog">
      {hint}
    </button>
    <div id={id} role="dialog" aria-label="Pangenome navigation" className="eg-nav-card" popover="auto"
      onToggle={e => {
        if (e.newState === "open") e.currentTarget.querySelector("button")?.focus({ preventScroll: true });
      }}
      onKeyDown={e => { if (e.key === "Escape") e.stopPropagation(); }}>
      <div className="eg-nav-heading">Pangenome navigation
        <button type="button" className="eg-panel-icon" aria-label="Close navigation help"
          popoverTarget={id} popoverTargetAction="hide"><XMarkIcon width={17} aria-hidden="true" /></button>
      </div>
      <p>In <b>Linear</b>, <b>Tube</b> and <b>Variants</b>, the graph and main tracks move together.</p>
      <dl>
        <dt><ArrowsRightLeftIcon width={16} aria-hidden="true" />Pan</dt>
        <dd>Drag the graph or ruler left or right. Release to move both views. <kbd>Esc</kbd> cancels.</dd>
        <dt><MagnifyingGlassPlusIcon width={16} aria-hidden="true" />Zoom</dt>
        <dd>Point at a site. Scroll up to zoom in or down to zoom out using the wheel or trackpad.</dd>
        <dt><CursorArrowRaysIcon width={16} aria-hidden="true" />Inspect</dt>
        <dd>Hover to follow a position in both views. Click a path to open Sequence.</dd>
      </dl>
      <p>In other views, pan or zoom with the main toolbar. Use <b>Undo</b> to return to the previous region.</p>
      <p>Built-in comparisons reopen with your session. Collapse the panel to keep the comparison or close it to remove it.</p>
      <a href={guide} target="_blank" rel="noopener noreferrer">Open navigation guide</a> · <VideoGuides />
    </div>
  </>;
}
