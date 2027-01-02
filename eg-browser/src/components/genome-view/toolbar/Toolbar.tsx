import { useEffect, useRef, useState } from "react";
import {
  ArrowUturnLeftIcon, ArrowUturnRightIcon, ArrowsUpDownIcon, BarsArrowDownIcon,
  BoltIcon, BookOpenIcon, HandRaisedIcon, MagnifyingGlassPlusIcon,
} from "@heroicons/react/24/outline";
import { ChevronLeftIcon, ChevronRightIcon } from "@heroicons/react/20/solid";
import cloneDeep from "lodash/cloneDeep";
import { Tool, TOGGLE_TOOLS } from "wuepgg3-track";
import type NavigationContext from "wuepgg3-track/src/models/NavigationContext";
import { useAppSelector, useAppDispatch, useUndoRedo } from "@/lib/redux/hooks";
import { selectToolState, setToggleTool, dispatchAction } from "@/lib/redux/slices/utilitySlice";
import { selectCurrentState } from "@/lib/redux/selectors";
import { selectCurrentSession, updateCurrentSession } from "@/lib/redux/slices/browserSlice";
import { shortcuts } from "@/components/root-layout/shortcuts";
import History from "../../navbar/History";
import HighlightMenu from "./HighlightMenu";
import ReorderMany from "./ReorderMany";
import "./Toolbar.css";

interface ToolbarProps {
  navContext: NavigationContext;
  onNewRegionSelect: (start: number, end: number, highlightSearch?: boolean) => void;
  windowWidth?: number;
}

function MarkerIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    <path d="m7 13 11-11 4 4-11 11zM8 14l-4 4h5l1.5-1.5" />
    <path d="M3 21h14" strokeWidth="2.5" />
  </svg>;
}

const modes = [
  { tool: Tool.Drag, label: "Drag", Icon: HandRaisedIcon, hint: "Drag to move along the genome" },
  { tool: Tool.Reorder, label: "Reorder", Icon: ArrowsUpDownIcon, hint: "Drag a track up or down" },
  { tool: Tool.Zoom, label: "Zoom", Icon: MagnifyingGlassPlusIcon, hint: "Drag across a region to zoom in" },
  { tool: Tool.Highlight, label: "Highlight", Icon: MarkerIcon, hint: "Drag to highlight a region" },
];

const navigation = [
  { tool: Tool.PanLeft, label: "Pan left", content: <ChevronLeftIcon /> },
  { tool: Tool.ZoomInFiveFold, label: "Zoom in 5", content: "+5", hint: "Zoom in to one fifth of the span" },
  { tool: Tool.ZoomInOneFold, label: "Zoom in 1", content: "+1", hint: "Zoom in to half the span" },
  { tool: Tool.ZoomInOneThirdFold, label: "Zoom in ⅓", content: "+⅓", hint: "Reduce the span by a third" },
  { tool: Tool.ZoomOutOneThirdFold, label: "Zoom out ⅓", content: "−⅓", hint: "Increase the span by a third" },
  { tool: Tool.ZoomOutOneFold, label: "Zoom out 1", content: "−1", hint: "Double the span" },
  { tool: Tool.ZoomOutFiveFold, label: "Zoom out 5", content: "−5", hint: "Show five times the span" },
  { tool: Tool.PanRight, label: "Pan right", content: <ChevronRightIcon /> },
];

function buttonInfo(tool: Tool, label: string, hint = label) {
  const keys = shortcuts.find(item => item.tool === tool)?.keys.map(key => "Alt+" + key);
  return {
    type: "button" as const, "aria-label": label, "aria-keyshortcuts": keys?.join(" "),
    title: keys ? hint + " (" + keys.join(" or ") + ")" : hint,
  };
}

export default function Toolbar({ navContext, onNewRegionSelect, windowWidth = 400 }: ToolbarProps) {
  const dispatch = useAppDispatch();
  const { tool } = useAppSelector(selectToolState);
  const session = useAppSelector(selectCurrentSession);
  const currentState = useAppSelector(selectCurrentState);
  const { undo, redo, canUndo, canRedo, jumpToPast, jumpToFuture, clearHistory } = useUndoRedo();
  const reorderButton = useRef<HTMLButtonElement>(null);
  const highlightButton = useRef<HTMLButtonElement>(null);
  const historyButton = useRef<HTMLButtonElement>(null);
  const selectAll = useRef<HTMLInputElement>(null);
  const [touchMode, setTouchMode] = useState(false);
  const touchHint = tool === Tool.Zoom ? "Swipe across tracks to zoom"
    : tool === Tool.Highlight ? "Swipe across tracks to highlight"
    : tool === Tool.Reorder ? "Drag plots. Swipe labels to scroll."
    : null;
  const tracks = session?.tracks ?? [];
  const allSelected = !!tracks.length && tracks.every(track => track.isSelected);
  const mixed = !allSelected && tracks.some(track => track.isSelected);
  useEffect(() => {
    if (selectAll.current) selectAll.current.indeterminate = mixed;
  }, [mixed]);

  function choose(next: string | null) {
    if (next === null || TOGGLE_TOOLS.has(next)) dispatch(setToggleTool(next));
  }

  const controls = (
    <div className="genome-tools" role="group" aria-label="Track tools">
      <div className="eg-tool-set eg-modes">
        <label className="eg-select-all" title="Select or clear all tracks">
          <input ref={selectAll} type="checkbox" aria-label="Select All/None tracks"
            checked={allSelected} disabled={!tracks.length} onChange={event => {
              const isSelected = event.target.checked;
              dispatch(updateCurrentSession({ tracks: tracks.map(track => Object.assign(cloneDeep(track), { isSelected })) }));
            }} />
        </label>
        {modes.map(({ tool: mode, label, Icon, hint }) =>
          <button key={mode} {...buttonInfo(mode, label, hint)} aria-pressed={tool === mode}
            onPointerDown={event => setTouchMode(event.pointerType === "touch")}
            onClick={() => choose(mode)}>
            <Icon aria-hidden="true" /><span>{label}</span>
          </button>)}
        <button ref={reorderButton} {...buttonInfo(Tool.ReorderMany, "Reorder many")}
          aria-expanded={tool === Tool.ReorderMany} onClick={() => choose(Tool.ReorderMany)}>
          <BarsArrowDownIcon aria-hidden="true" /><span>Reorder many</span>
        </button>
      </div>

      <div role="group" aria-label="Pan and zoom" className="eg-tool-set eg-pan-zoom">
        {navigation.map(({ tool: action, label, hint, content }) =>
          <button key={action} {...buttonInfo(action, label, hint)}
            onClick={() => dispatch(dispatchAction(action))}>{content}</button>)}
      </div>

      <div className="eg-tool-set eg-tool-lists">
        <button type="button" title="Undo" aria-label="Undo" onClick={undo} disabled={!canUndo}>
          <ArrowUturnLeftIcon aria-hidden="true" />
        </button>
        <button type="button" title="Redo" aria-label="Redo" onClick={redo} disabled={!canRedo}>
          <ArrowUturnRightIcon aria-hidden="true" />
        </button>
        <button ref={historyButton} {...buttonInfo(Tool.History, "Operation history")}
          aria-expanded={tool === Tool.History} onClick={() => choose(Tool.History)}>
          <BookOpenIcon aria-hidden="true" /><span>History</span>
        </button>
        <button ref={highlightButton} {...buttonInfo(Tool.highlightMenu, "Highlight list")}
          aria-expanded={tool === Tool.highlightMenu} onClick={() => choose(Tool.highlightMenu)}>
          <BoltIcon aria-hidden="true" /><span>Highlight list</span>
        </button>
      </div>

      {tool === Tool.highlightMenu && navContext && <HighlightMenu
        selectedTool={tool} onNewRegion={onNewRegionSelect} handleToolClick={choose}
        navContext={navContext} windowWidth={windowWidth} anchorEl={highlightButton} />}
      {tool === Tool.ReorderMany && <ReorderMany tracks={tracks}
        handleToolClick={choose} windowWidth={windowWidth} anchorEl={reorderButton} />}
      {tool === Tool.History && <History
        state={{ past: currentState?.past ?? [], present: currentState?.present ?? null, future: currentState?.future ?? [] }}
        jumpToPast={jumpToPast} jumpToFuture={jumpToFuture} clearHistory={clearHistory}
        handleToolClick={choose} anchorEl={historyButton} />}
    </div>
  );

  if (!touchMode || !touchHint) return controls;
  return (
    <>
      {controls}
      <div className="eg-touch-guide">
        <span role="status">{touchHint}</span>
        <button type="button" onClick={() => choose(Tool.Drag)}>Done</button>
      </div>
    </>
  );
}
