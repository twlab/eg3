import React, { useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { PortalContext } from "wuepgg3-track";
import ResizablePanel from "../ui/panel/ResizablePanel";
import "../genome-view/toolbar/HighlightMenu.css";
/**
 * A component to show users' history of operations
 * @param props The component props
 * @returns The History component
 */

type Props = {
  state: {
    past: any[];
    present?: any;
    future: any[];
  };
  jumpToPast: (index: number) => void;
  clearHistory: () => void;
  jumpToFuture: (index: number) => void;
  handleToolClick: (tool: string | null) => void;
  anchorEl?: React.RefObject<HTMLElement | null>;
};
const History: React.FC<Props> = ({
  state,
  jumpToPast,
  jumpToFuture,
  clearHistory,
  handleToolClick,
  anchorEl,
}) => {
  const portalTarget = useContext(PortalContext);
  const [checkStateEmpty, setCheckStateEmpty] = useState(false);

  const handleCloseModal = () => {
    handleToolClick(null);
  };

  function handleClear() {
    setCheckStateEmpty(true);
    renderHistory();
    clearHistory();
  }
  const renderHistory = () => {
    const { past, present, future } = state;

    if ((past.length === 0 && future.length === 0) || checkStateEmpty) {
      return <p className="eg-panel-section eg-panel-note">No operation history yet!</p>;
    }

    const pastItems = makeItemList(past, (index) => jumpToPast(index), "past");
    const futureItems = makeItemList(
      future,
      (index) => jumpToFuture(index),
      "future",
    );
    const presentItems = present
      ? makeItemList([present], () => {}, "present", true)
      : null;

    return (
      <div>
        {past.length > 0 && <h3 className="eg-history-group">Go back</h3>}
        {pastItems}
        {presentItems && <h3 className="eg-history-group">Current</h3>}
        {presentItems}
        {future.length > 0 && <h3 className="eg-history-group">Go forward</h3>}
        {futureItems}
      </div>
    );
  };

  const makeItemList = (
    stateList: any[],
    callback: (index: number) => void,
    _type: string,
    isCurrent = false,
  ) => {
    const items = stateList.map((value, index) => {
      const currentSessionKey = value.currentSession;
      let stateData = null;
      if (
        currentSessionKey &&
        value.sessions.entities[`${currentSessionKey}`]
      ) {
        stateData = value.sessions.entities[`${currentSessionKey}`];
      }

      const trackCount = stateData?.tracks?.length ?? 0;
      const highlightCount = stateData?.highlights?.length ?? 0;
      const details = (
        <span>
          {stateData?.userViewRegion || stateData?.viewRegion || "(None)"}
          <span className="eg-panel-note">
            {" · "}{trackCount} {trackCount === 1 ? "track" : "tracks"}
            {highlightCount > 0 && ` · ${highlightCount} ${highlightCount === 1 ? "highlight" : "highlights"}`}
          </span>
        </span>
      );
      return (
        <li key={index}>
          {isCurrent ? (
            <div className="eg-tool-entry" aria-current="step">
              {details}
              <strong>Current</strong>
            </div>
          ) : (
            <button type="button" className="eg-tool-entry" onClick={() => callback(index)}>
              {details}
              <span className="eg-panel-link">Select</span>
            </button>
          )}
        </li>
      );
    });
    return <ol>{items}</ol>;
  };
  useEffect(() => {
    setCheckStateEmpty(false);
  }, [state]);
  return (
    <>
      {createPortal(
        (() => {
          const rect = anchorEl?.current?.getBoundingClientRect();
          const top = rect ? Math.round(rect.bottom) + 8 : 90;
          const left = rect ? Math.round(rect.left) : 100;
          return (
            <div style={{ position: "fixed", top, left, zIndex: 1000 }}>
              <ResizablePanel
                title="Operation History"
                initialWidth={450}
                initialHeight={360}
                onClose={handleCloseModal}
                navigationPath={[]}
                header
                excludeRefs={anchorEl ? [anchorEl] : []}
              >
                <div className="eg-tool-actions">
                  <button type="button" onClick={handleClear} className="eg-action eg-outline">
                    Clear History
                  </button>
                </div>
                {renderHistory()}
              </ResizablePanel>
            </div>
          );
        })(), portalTarget ??
      document.body
      )}
    </>
  );
};

export default History;
