import { useEffect, useRef } from "react";
import { lazy, Suspense } from "react";
import {
  selectScreenShotData,
  selectScreenShotOpen,
  updateScreenShotData,
  updateScreenShotOpen,
} from "@/lib/redux/slices/hubSlice";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import useExpandedNavigationTab from "../../../../../lib/hooks/useExpandedNavigationTab";
import {
  selectDarkTheme,
  selectTrackLegendWidth,
} from "@/lib/redux/slices/settingsSlice";

const ScreenshotUI = lazy(() => import("./ScreenshotUI"));

export default function Screenshot() {
  useExpandedNavigationTab();
  const darkTheme = useAppSelector(selectDarkTheme);
  const screenShotData = useAppSelector(selectScreenShotData);
  const isOpen = useAppSelector(selectScreenShotOpen);
  const isRetakeScreenshot = useRef<boolean>(false);
  const dispatch = useAppDispatch();
  const legendWidth = useAppSelector(selectTrackLegendWidth);
  function retakeScreenshot() {
    dispatch(updateScreenShotData({}));
    dispatch(updateScreenShotOpen(false));
    isRetakeScreenshot.current = true;
  }

  useEffect(() => {
    if (
      screenShotData &&
      Object.keys(screenShotData).length === 0 &&
      isRetakeScreenshot.current
    ) {
      dispatch(updateScreenShotOpen(true));
      isRetakeScreenshot.current = false;
    }
  }, [screenShotData]);

  useEffect(() => {
    dispatch(updateScreenShotOpen(true));

    return () => {
      dispatch(updateScreenShotOpen(false));
      dispatch(updateScreenShotData({}));
    };
  }, []);

  return Object.keys(screenShotData).length > 0 && isOpen ? (
    <div>
      <Suspense fallback={<div className="eg-panel-section eg-panel-note" role="status">Loading tool…</div>}>
        <ScreenshotUI
          highlights={screenShotData.highlights}
          needClip={true}
          legendWidth={legendWidth}
          primaryView={screenShotData.primaryView}
          darkTheme={
            darkTheme !== null || darkTheme !== undefined ? darkTheme : false
          }
          viewWindow={screenShotData.viewWindow}
          tracks={screenShotData.tracks}
          trackData={screenShotData.trackData}
          metadataTerms={[]}
          retakeScreenshot={retakeScreenshot}
          windowWidth={screenShotData.windowWidth}
          xOffset={screenShotData.xOffset}
          selectedRegionSet={screenShotData.selectedRegionSet}
        />
      </Suspense>
    </div>
  ) : (
    <div className="eg-panel-section eg-panel-note" role="status">No tracks in view</div>
  );
}
