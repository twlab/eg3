import React, { useContext } from "react";
import { ColorPicker, PortalContext, type IHighlightInterval } from "wuepgg3-track";
import "./HighlightMenu.css";
import type NavigationContext from "wuepgg3-track/src/models/NavigationContext";
import { clipHighlight, highlightCoordinates } from "wuepgg3-track/src/models/highlightInterval";
import ResizablePanel from "../../ui/panel/ResizablePanel";
import {
  selectCurrentSession,
  updateCurrentSession,
} from "@/lib/redux/slices/browserSlice";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { createPortal } from "react-dom";

interface HighlightMenuProps {
  navContext: NavigationContext;
  selectedTool: any;
  onNewRegion: (start: number, end: number) => void;
  handleToolClick: (tool: any) => void;
  windowWidth: number;
  anchorEl?: React.RefObject<HTMLElement | null>;
}

const HighlightMenu: React.FC<HighlightMenuProps> = ({
  onNewRegion,
  handleToolClick,
  navContext,
  anchorEl,
}) => {
  const dispatch = useAppDispatch();
  const portalTarget = useContext(PortalContext);
  const currentSession = useAppSelector(selectCurrentSession);

  function updateHighlight(index: number, change?: Partial<IHighlightInterval>) {
    if (!currentSession) return;
    const highlights = [...currentSession.highlights];
    if (change) highlights[index] = { ...highlights[index], ...change };
    else highlights.splice(index, 1);
    dispatch(updateCurrentSession({ highlights }));
  }

  const handleCloseModal = () => {
    handleToolClick(null);
  };

  const anchorRect = anchorEl?.current?.getBoundingClientRect();
  const panelTop = anchorRect ? Math.round(anchorRect.bottom) + 8 : 90;
  const panelLeft = anchorRect ? Math.round(anchorRect.left) : 100;

  const invalidSet = currentSession?.selectedRegionSet && !navContext._isRegionSet;
  const highlightElements = invalidSet ? (
    <p className="eg-panel-section" role="alert">Edit or exit the invalid region set to view highlights.</p>
  ) : currentSession?.highlights?.length ? (
    <ol>
      {currentSession.highlights.map(
        (item, index) => (
          <HighlightItem
            key={index}
            interval={item}
            onUpdate={change => updateHighlight(index, change)}
            onNewRegion={onNewRegion}
            navContext={navContext}
          />
        ),
      )}
    </ol>
  ) : (
    <div className="eg-panel-section">
      <h4 className="eg-panel-heading">No highlights</h4>
      <p className="eg-panel-note">
        Select a region with the highlight tool and it will show up here.
      </p>
    </div>
  );

  return createPortal(
    <div
      style={{
        position: "fixed",
        top: panelTop,
        left: panelLeft,
        zIndex: 1000,
      }}
    >
      <ResizablePanel
        title="Highlights"
        initialWidth={500}
        initialHeight={420}
        onClose={handleCloseModal}
        navigationPath={[]}
        header
        excludeRefs={anchorEl ? [anchorEl] : []}
      >
        {!invalidSet && (currentSession?.highlights?.length ?? 0) > 0 && (
          <div className="eg-tool-actions">
            <button
              type="button"
              onClick={() => dispatch(updateCurrentSession({ highlights: [] }))}
              className="eg-action eg-outline"
            >
              Remove all
            </button>
          </div>
        )}
        {highlightElements}
      </ResizablePanel>
    </div>,
    portalTarget ?? document.body,
  );
};

interface HighlightItemProps {
  interval: IHighlightInterval;
  onUpdate: (change?: Partial<IHighlightInterval>) => void;
  onNewRegion: HighlightMenuProps["onNewRegion"];
  navContext: NavigationContext;
}

const HighlightItem: React.FC<HighlightItemProps> = ({
  interval,
  onUpdate,
  onNewRegion,
  navContext,
}) => {
  const clipped = clipHighlight(navContext, interval);
  const label = clipped && highlightCoordinates(navContext, clipped);

  return (
    <li className="eg-tool-entry eg-highlight-entry" style={{ borderLeftColor: interval.color }}>
      <span>{label || "Outside this view"}</span>
      <div className="eg-highlight-actions">
        <ColorPicker
          color={interval.color}
          disableAlpha={false}
          onChange={(color: any) => {
            const newColor = `rgba(${color.rgb.r}, ${color.rgb.g}, ${color.rgb.b}, ${0.15})`;
            onUpdate({ color: newColor });
          }}
        />
        <button
          onClick={() => onUpdate()}
          type="button"
          className="eg-panel-link"
        >
          Delete
        </button>
        <button
          onClick={() => onUpdate({ display: !interval.display })}
          type="button"
          className="eg-panel-link"
        >
          {interval.display ? "Hide" : "Show"}
        </button>
        <button
          disabled={!label}
          onClick={() => clipped && onNewRegion(clipped.start, clipped.end)}
          type="button"
          className="eg-panel-link"
        >
          Jump
        </button>
      </div>
    </li>
  );
};

export default HighlightMenu;
