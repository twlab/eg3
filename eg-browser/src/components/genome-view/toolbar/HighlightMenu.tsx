import React, { useContext } from "react";
import { PortalContext } from "wuepgg3-track";
import "./HighlightMenu.css";
import { navigationInput } from "wuepgg3-track/src/models/navigationInput";
import ResizablePanel from "../../ui/panel/ResizablePanel";
import {
  selectCurrentSession,
  updateCurrentSession,
} from "@/lib/redux/slices/browserSlice";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { ColorPicker } from "wuepgg3-track";
import { createPortal } from "react-dom";

export class HighlightInterval {
  start: number;
  end: number;
  display: boolean;
  color: string;
  tag: string;
  constructor(
    start: number,
    end: number,
    tag: string = "",
    color: string = "rgba(255,255,0, 0.3)",
    display: boolean = true,
  ) {
    this.start = start;
    this.end = end;
    this.tag = tag;
    this.color = color;
    this.display = display;
  }
}

interface HighlightMenuProps {
  genomeConfig: any;
  selectedTool: any;
  onNewRegion: (start: number, end: number) => void;
  handleToolClick: (tool: any) => void;
  windowWidth: number;
  anchorEl?: React.RefObject<HTMLElement | null>;
}

const HighlightMenu: React.FC<HighlightMenuProps> = ({
  onNewRegion,
  handleToolClick,
  genomeConfig,
  anchorEl,
}) => {
  const dispatch = useAppDispatch();
  const portalTarget = useContext(PortalContext);
  const currentSession = useAppSelector(selectCurrentSession);

  const handleHighlightIntervalUpdate = (
    doDelete: boolean,
    index: number,
    interval?: HighlightInterval,
  ): void => {
    if (!currentSession) return;

    if (doDelete) {
      const newIntervals = [
        ...currentSession.highlights.slice(0, index),
        ...currentSession.highlights.slice(
          index + 1,
          currentSession.highlights.length,
        ),
      ];

      dispatch(updateCurrentSession({ highlights: newIntervals }));
    } else {
      const newIntervals: any = [...currentSession.highlights];
      newIntervals.splice(index, 1, interval);

      dispatch(updateCurrentSession({ highlights: newIntervals }));
    }
  };

  const handleViewRegionJump = (interval: HighlightInterval): void => {
    const { start, end } = interval;
    onNewRegion(start, end);
  };

  const handleCloseModal = () => {
    handleToolClick(null);
  };

  const anchorRect = anchorEl?.current?.getBoundingClientRect();
  const panelTop = anchorRect ? Math.round(anchorRect.bottom) + 8 : 90;
  const panelLeft = anchorRect ? Math.round(anchorRect.left) : 100;

  const highlightElements = currentSession?.highlights?.length ? (
    <ol>
      {currentSession.highlights.map(
        (item: HighlightInterval, index: number) => (
          <HighlightItem
            key={index}
            interval={item}
            index={index}
            onHandleHighlightIntervalUpdate={handleHighlightIntervalUpdate}
            onHandleViewRegionJump={handleViewRegionJump}
            genomeConfig={genomeConfig}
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
        {(currentSession?.highlights?.length ?? 0) > 0 && (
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
  interval: HighlightInterval;
  onHandleHighlightIntervalUpdate: (
    doDelete: boolean,
    index: number,
    interval?: HighlightInterval,
  ) => void;
  onHandleViewRegionJump: (interval: HighlightInterval) => void;
  index: number;

  genomeConfig: any;
}

const HighlightItem: React.FC<HighlightItemProps> = ({
  interval,
  index,
  onHandleHighlightIntervalUpdate,
  onHandleViewRegionJump,
  genomeConfig,
}) => {
  const navContext = genomeConfig.navContext;

  return (
    <li className="eg-tool-entry eg-highlight-entry" style={{ borderLeftColor: interval.color }}>
      <span>
        {navContext.getLociInInterval(interval.start, interval.end)
          .map((locus: { toString(): string }) => navigationInput(locus.toString()))
          .join(", ")}
      </span>
      <div className="eg-highlight-actions">
        <ColorPicker
          color={interval.color}
          disableAlpha={false}
          onChange={(color: any) => {
            const newColor = `rgba(${color.rgb.r}, ${color.rgb.g}, ${color.rgb.b}, ${0.15})`;
            const newInterval = new HighlightInterval(
              interval.start,
              interval.end,
              interval.tag,
              newColor,
            );
            onHandleHighlightIntervalUpdate(false, index, newInterval);
          }}
        />
        <button
          onClick={() => onHandleHighlightIntervalUpdate(true, index)}
          type="button"
          className="eg-panel-link"
        >
          Delete
        </button>
        <button
          onClick={() => {
            const newInterval = new HighlightInterval(
              interval.start,
              interval.end,
              interval.tag,
              interval.color,
              !interval.display,
            );
            onHandleHighlightIntervalUpdate(false, index, newInterval);
          }}
          type="button"
          className="eg-panel-link"
        >
          {interval.display ? "Hide" : "Show"}
        </button>
        <button
          onClick={() => onHandleViewRegionJump(interval)}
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
