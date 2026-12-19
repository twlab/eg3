import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ChevronLeftIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { useAppDispatch, useAppSelector } from "../../../lib/redux/hooks";
import {
  setWidth as setTabWidth,
  setHeight as setTabHeight,
  selectTabPanelWidth,
  selectTabPanelHeight,
} from "../../../lib/redux/slices/tabPanelSlice";
import {
  selectExpandNavigationTab,
  selectMidSizeNavigationTab,
} from "../../../lib/redux/slices/navigationSlice";

interface ResizablePanelProps {
  title?: string;
  initialWidth?: number | string;
  initialHeight?: number | string;
  minWidth?: number;
  maxWidth?: number;
  minHeight?: number;
  maxHeight?: number;
  onClose?: () => void;
  onIncrement?: () => void;
  docked?: boolean;
  onDockChange?: (docked: boolean) => void;
  onPinChange?: (pinned: boolean) => void;
  children?: React.ReactNode;
  navigationPath: { path: string }[];
  header?: boolean;
  /** Controls rendered at the far left of the drag bar, before the title. */
  leading?: React.ReactNode;
  /** Controls rendered at the right of the drag bar, before the close button. */
  actions?: React.ReactNode;
  excludeRefs?: React.RefObject<HTMLElement | null>[];
}

function viewportSize() {
  return {
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
  };
}

export default function ResizablePanel(props: ResizablePanelProps) {
  const {
    title,
    initialWidth,
    initialHeight,
    minWidth = 250,
    maxWidth,
    minHeight = 250,
    maxHeight,
    onClose,
    docked = false,
    onDockChange,
    navigationPath,
    children,
    header,
    leading,
    actions,
    excludeRefs,
  } = props;

  const panelRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState<number | string>(initialWidth ?? minWidth);
  const [height, setHeight] = useState<number | string>(
    initialHeight ?? minHeight,
  );
  const [translate, setTranslate] = useState({ x: 0, y: 0 });
  const dragOffset = useRef({ x: 0, y: 0 });
  const [viewport, setViewport] = useState(viewportSize);
  const [isResizing, setIsResizing] = useState(false);
  const [pinned, setPinned] = useState(false);

  const togglePin = (e: React.PointerEvent | React.MouseEvent) => {
    e.stopPropagation();
    setPinned(!pinned);
    props.onPinChange?.(!pinned);
  };

  const dragState = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    naturalLeft: number;
    naturalTop: number;
    panelWidth: number;
    panelHeight: number;
  } | null>(null);
  const resizeState = useRef<{
    resizing: boolean;
    startX: number;
    startY: number;
    startW: number;
    startH: number;
  } | null>(null);

  const dispatch = useAppDispatch();
  const sliceWidth = useAppSelector(selectTabPanelWidth);
  const sliceHeight = useAppSelector(selectTabPanelHeight);
  const expandNavigationTab = useAppSelector(selectExpandNavigationTab);
  const midSizeNavTab = useAppSelector(selectMidSizeNavigationTab);
  const THROTTLE_MS = 1000; // throttle before dispatching
  const DIFF_THRESHOLD = 15;
  const lastDispatchRef = useRef<number>(0);
  const pendingRef = useRef<{ w?: number; h?: number } | null>(null);
  const timeoutRef = useRef<number | null>(null);
  const latestSliceRef = useRef({ w: sliceWidth, h: sliceHeight });
  // preview during drag: don't update React state on every pointermove
  const pendingPreviewRef = useRef<{ w?: number; h?: number } | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    latestSliceRef.current = { w: sliceWidth, h: sliceHeight };
  }, [sliceWidth, sliceHeight]);

  const flushPending = () => {
    const pending = pendingRef.current;
    if (!pending) return;

    const { w, h } = pending;

    if (typeof w === "number") {
      if (Math.abs(w - latestSliceRef.current.w) >= DIFF_THRESHOLD) {
        dispatch(setTabWidth(Math.round(w)));
        latestSliceRef.current.w = Math.round(w);
      }
    }

    if (typeof h === "number") {
      if (Math.abs(h - latestSliceRef.current.h) >= DIFF_THRESHOLD) {
        dispatch(setTabHeight(Math.round(h)));
        latestSliceRef.current.h = Math.round(h);
      }
    }

    pendingRef.current = null;
    lastDispatchRef.current = Date.now();
    if (timeoutRef.current) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  };

  const scheduleDispatch = (w: number, h: number) => {
    const now = Date.now();
    const since = now - lastDispatchRef.current;
    pendingRef.current = { ...(pendingRef.current || {}), w, h };

    if (since >= THROTTLE_MS) {
      flushPending();
      return;
    }

    if (!timeoutRef.current) {
      timeoutRef.current = window.setTimeout(() => {
        flushPending();
      }, THROTTLE_MS - since) as unknown as number;
    }
  };

  useEffect(() => {
    return () => {
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
    };
  }, []);

  // Close on outside click when not pinned
  useEffect(() => {
    if (!onClose || pinned || docked) return;
    const handleOutsideClick = (e: PointerEvent) => {
      if (excludeRefs?.some((r) => r.current?.contains(e.target as Node)))
        return;
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener("pointerdown", handleOutsideClick);
    return () =>
      document.removeEventListener("pointerdown", handleOutsideClick);
  }, [pinned, docked, onClose, excludeRefs]);

  // overlay helpers: lightweight DOM element updated via rAF
  const createGhost = (left: number, top: number, w: number, h: number) => {
    if (ghostRef.current) return;
    const el = document.createElement("div");
    // we use ghost so that it doesn't re-render on every drag resize only when user let go
    el.style.position = "fixed";
    el.style.left = Math.round(left) + "px";
    el.style.top = Math.round(top) + "px";
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
    el.style.border = "2px dashed rgba(31,111,255,0.7)";
    // change ghost box opacity
    el.style.background = "rgba(255, 255, 255, 0.3)";
    el.style.transition =
      "width 80ms linear, height 80ms linear, left 80ms linear, top 80ms linear";
    el.style.zIndex = "900";
    el.style.pointerEvents = "none";
    el.style.zIndex = "9999";
    el.style.boxSizing = "border-box";
    document.body.appendChild(el);
    ghostRef.current = el;
  };

  const updateGhost = (w: number, h: number) => {
    const el = ghostRef.current;
    if (!el || !panelRef.current) return;
    // position ghost relative to viewport using panel rect so it won't be clipped
    const rect = panelRef.current.getBoundingClientRect();
    el.style.left = `${Math.round(rect.left)}px`;
    el.style.top = `${Math.round(rect.top)}px`;
    el.style.width = `${Math.round(w)}px`;
    el.style.height = `${Math.round(h)}px`;
  };

  const removeGhost = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (ghostRef.current) {
      ghostRef.current.remove();
      ghostRef.current = null;
    }
    pendingPreviewRef.current = null;
  }, []);

  // The preview lives under document.body and can outlive a panel closed with Esc.
  useEffect(() => removeGhost, [removeGhost]);

  const scheduleGhostUpdate = (w: number, h: number) => {
    pendingPreviewRef.current = { ...(pendingPreviewRef.current || {}), w, h };
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const p = pendingPreviewRef.current;
      if (p && typeof p.w === "number" && typeof p.h === "number")
        updateGhost(p.w, p.h);
    });
  };

  // Watch local width/height state and schedule throttled slice updates
  useEffect(() => {
    const numericW = parseSizeToNumber(width, 0);
    const numericH = parseSizeToNumber(height, 0);
    scheduleDispatch(numericW, numericH);
  }, [width, height]);

  // helper to convert sizes like '70vh' to pixels
  const parseSizeToNumber = (val: number | string, fallback: number) => {
    if (typeof val === "number") return val;
    if (typeof val === "string") {
      if (val.endsWith("vh")) {
        const n = parseFloat(val.replace("vh", ""));
        if (!isNaN(n)) return (n / 100) * window.innerHeight;
      }
      const n = parseFloat(val);
      if (!isNaN(n)) return n;
    }
    return fallback;
  };

  // Only a change of navigation mode should reset a user's chosen size.
  const mode = expandNavigationTab
    ? "expanded"
    : midSizeNavTab
    ? "mid"
    : "normal";
  const previousMode = useRef("normal");
  useEffect(() => {
    if (previousMode.current === mode) return;
    previousMode.current = mode;
    if (mode === "normal") {
      setWidth(initialWidth ?? minWidth);
      setHeight(initialHeight ?? minHeight);
      return;
    }

    const panelSize = (
      current: number | string,
      initial: number | string,
      available: number,
      expanded: number,
      mid: number,
    ) => {
      const base = parseSizeToNumber(initial, 0);
      const size = parseSizeToNumber(current, 0);
      const other = Math.round(
        available * (mode === "expanded" ? mid : expanded),
      );
      const target = Math.round(
        available * (mode === "expanded" ? expanded : mid),
      );
      return Math.max(base, size === base || size === other ? target : size);
    };

    // On phones both expanded modes need the full width.
    const narrow = window.innerWidth < 600;
    setWidth((w) =>
      panelSize(w, initialWidth ?? minWidth, window.innerWidth, narrow ? 1 : 0.6, narrow ? 1 : 0.5),
    );
    setHeight((h) =>
      panelSize(h, initialHeight ?? minHeight, window.innerHeight, 0.9, 0.75),
    );
  }, [mode, initialWidth, initialHeight, minWidth, minHeight]);

  // An embed may occupy just part of the page. The consent row, when
  // present, also takes up space outside the workspace.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const workspace = panel?.closest<HTMLElement>(".eg-workspace");
    const host = panel?.closest<HTMLElement>(".eg-browser");
    const header = panel?.closest<HTMLElement>(".browser-header");
    const measure = () => {
      const { width, height } = viewportSize();
      const available = Math.min(host?.clientHeight || height, workspace?.clientHeight || height);
      setViewport({
        width: Math.min(width, workspace?.clientWidth || width),
        height: Math.min(height, Math.max(0, available - (header?.offsetHeight ?? 0))),
      });
    };
    const observer = new ResizeObserver(measure);
    for (const element of [host, workspace, header]) {
      if (element) observer.observe(element);
    }
    measure();
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  // Measure after layout: the anchor itself may move when the navbar wraps or
  // the toolbar reflows. Never turn an automatic correction into a user drag.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (docked || !panel || dragState.current?.dragging || resizeState.current?.resizing)
      return;
    const rect = panel.getBoundingClientRect();
    // Prefer the visible part of the host. If the page scrolls a small
    // embed partly off screen, keep the whole panel inside that embed.
    const host = panel.closest(".eg-workspace")?.getBoundingClientRect();
    const clamp = (offset: number, origin: number, size: number, start: number, end: number, limit: number) => {
      const first = Math.min(Math.max(0, start), end - size);
      const last = Math.min(end, limit) - size;
      return Math.max(first - origin, Math.min(offset, last - origin));
    };
    const x = clamp(dragOffset.current.x, rect.left - translate.x, rect.width,
      host?.left ?? 0, host?.right ?? window.innerWidth, window.innerWidth);
    const y = clamp(dragOffset.current.y, rect.top - translate.y, rect.height,
      host?.top ?? 0, host?.bottom ?? window.innerHeight, window.innerHeight);
    if (Math.abs(x - translate.x) > 0.5 || Math.abs(y - translate.y) > 0.5)
      setTranslate({ x, y });
  }, [viewport, width, height, title, children, translate, docked]);

  useEffect(() => {
    const onPointerMove = (ev: PointerEvent) => {
      if (dragState.current?.dragging) {
        const dx = ev.clientX - dragState.current.startX;
        const dy = ev.clientY - dragState.current.startY;
        const {
          naturalLeft,
          naturalTop,
          panelWidth,
          panelHeight,
          origX,
          origY,
        } = dragState.current;
        // Left/right: at most 80% of panel width can go off-screen
        const minX = -naturalLeft - panelWidth * 0.8;
        const maxX = window.innerWidth - naturalLeft - panelWidth * 0.2;
        // Top: hard stop at window top; Bottom: at most 80% of panel height can go off-screen
        const minY = -naturalTop;
        const maxY = window.innerHeight - naturalTop - panelHeight * 0.2;
        dragOffset.current = {
          x: Math.max(minX, Math.min(maxX, origX + dx)),
          y: Math.max(minY, Math.min(maxY, origY + dy)),
        };
        setTranslate(dragOffset.current);
      }
      if (resizeState.current?.resizing) {
        const dx = ev.clientX - resizeState.current.startX;
        const dy = ev.clientY - resizeState.current.startY;

        const newW = Math.min(
          viewport.width,
          maxWidth ?? Infinity,
          Math.max(minWidth, resizeState.current.startW + dx),
        );
        const newH = Math.min(
          viewport.height,
          maxHeight ?? Infinity,
          Math.max(minHeight, resizeState.current.startH + dy),
        );
        // update a lightweight ghost preview instead of React state to avoid reflow churn
        scheduleGhostUpdate(newW, newH);
        pendingPreviewRef.current = { w: newW, h: newH };
      }
    };

    const onPointerUp = () => {
      if (dragState.current) dragState.current.dragging = false;
      if (resizeState.current && resizeState.current.resizing) {
        // finalize previewed size (if any)
        const p = pendingPreviewRef.current;
        if (p && typeof p.w === "number" && typeof p.h === "number") {
          // apply final sizes to React state
          setWidth(Math.round(p.w));
          setHeight(Math.round(p.h));
          // schedule immediate dispatch by setting pendingRef and flushing
          pendingRef.current = { w: Math.round(p.w), h: Math.round(p.h) };
          flushPending();
        }
        // clean up preview
        removeGhost();
        setIsResizing(false);
        resizeState.current.resizing = false;
      }
    };

    const cancelGesture = () => {
      dragState.current = null;
      if (!resizeState.current?.resizing) return;
      resizeState.current = null;
      removeGhost();
      setIsResizing(false);
    };

    document.addEventListener("pointermove", onPointerMove);
    document.addEventListener("pointerup", onPointerUp);
    document.addEventListener("pointercancel", cancelGesture);
    window.addEventListener("blur", cancelGesture);
    return () => {
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerup", onPointerUp);
      document.removeEventListener("pointercancel", cancelGesture);
      window.removeEventListener("blur", cancelGesture);
    };
  }, [minWidth, maxWidth, minHeight, maxHeight, viewport, removeGhost]);

  const onHeaderPointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    const rect = panelRef.current?.getBoundingClientRect();
    const pw = rect ? rect.width : parseSizeToNumber(width, 300);
    const ph = rect ? rect.height : parseSizeToNumber(height, 300);
    dragState.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: translate.x,
      origY: translate.y,
      naturalLeft: rect ? rect.left - translate.x : 0,
      naturalTop: rect ? rect.top - translate.y : 0,
      panelWidth: pw,
      panelHeight: ph,
    };
  };

  const onResizePointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    const rect = panelRef.current?.getBoundingClientRect();
    const numericW = rect?.width ?? parseSizeToNumber(width, 680);
    const numericH = rect?.height ?? parseSizeToNumber(height, 680);
    resizeState.current = {
      resizing: true,
      startX: e.clientX,
      startY: e.clientY,
      startW: numericW,
      startH: numericH,
    };
    // create a lightweight ghost overlay so dragging doesn't cause React re-renders
    if (rect) createGhost(rect.left, rect.top, numericW, numericH);
    setIsResizing(true);
  };

  const panelStyle: React.CSSProperties = {
    width: docked ? "100%" : width,
    height: docked ? "100%" : height,
    transform: docked ? undefined : `translate(${translate.x}px, ${translate.y}px)`,
    position: "relative",
    pointerEvents: "auto",
    display: "flex",
    flexDirection: "column",
    boxSizing: "border-box",
    minWidth: 0,
    maxWidth: docked ? undefined : Math.min(maxWidth ?? Infinity, viewport.width),
    maxHeight: docked ? undefined : Math.min(maxHeight ?? Infinity, viewport.height),
    zIndex: 51,
  };

  const destination = navigationPath[navigationPath.length - 1]?.path;
  const heading = destination
    ? destination.split("-").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ")
    : title;

  return (
    <div ref={panelRef} style={panelStyle} className="eg-panel" role="region" aria-label={heading}>
      <div className="eg-panel-bar" onPointerDown={docked ? undefined : onHeaderPointerDown}>
        {leading && <div onPointerDown={event => event.stopPropagation()}>{leading}</div>}
        {destination ? (
          <button type="button" className="eg-panel-icon" title={"Back to " + title} aria-label="Back"
            onClick={props.onIncrement} onPointerDown={event => event.stopPropagation()}>
            <ChevronLeftIcon width={18} aria-hidden="true" />
          </button>
        ) : !docked && (
          <svg className="eg-panel-grip" width="9" height="16" viewBox="0 0 9 16" aria-hidden="true">
            <path stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" d="M2 3h0m0 5h0m0 5h0M7 3h0m0 5h0m0 5h0" />
          </svg>
        )}
        <strong title={heading}>{heading}</strong>
        <div className="eg-panel-actions" onPointerDown={event => event.stopPropagation()}>
          {!docked && <button type="button" className="eg-panel-pin" aria-pressed={pinned}
            title={pinned ? "Close on outside click" : "Stay open when you click outside this panel"}
            onClick={togglePin}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill={pinned ? "currentColor" : "none"}
              stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 3h12M8 3v7l-4 4v2h16v-2l-4-4V3M12 16v6" />
            </svg>
            Keep open
          </button>}
          {onDockChange && (
            <button type="button" className="eg-panel-dock"
              title={docked ? "Return to a floating panel" : "Keep open beside the tracks"}
              onClick={() => onDockChange(!docked)}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20"
                fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
                <rect x="2" y="3" width="16" height="14" rx="2" />
                <path d="M12 3v14" />
                <path fill="currentColor" stroke="none" d="M13 4h4v12h-4z" opacity=".35" />
              </svg>
              {docked ? "Undock" : "Dock right"}
            </button>
          )}
          {actions}
          {header && (
            <button type="button" className="eg-panel-icon" onClick={onClose}
              aria-label="Close" title="Close (Esc)">
              <XMarkIcon width={18} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      <div className="eg-panel-content" style={isResizing ? { opacity: 0.9, pointerEvents: "none" } : undefined}>
        {children}
      </div>
      {!docked && <div onPointerDown={onResizePointerDown} className="eg-panel-resize" title="Drag to resize">
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          <path stroke="currentColor" strokeWidth="1.6" d="M2 12 12 2m-5 10 5-5" />
        </svg>
      </div>}
    </div>
  );
}
