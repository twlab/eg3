import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  selectScreenShotData, selectScreenShotOpen, updateScreenShotData, updateScreenShotOpen,
} from "@/lib/redux/slices/hubSlice";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession } from "@/lib/redux/slices/browserSlice";
import { selectDarkTheme } from "@/lib/redux/slices/settingsSlice";
import useExpandedNavigationTab from "@/lib/hooks/useExpandedNavigationTab";
import { dynamicTypes } from "wuepgg3-track/src/lib/browserFeatures";
import type { Snapshot } from "./figureSvg";

const ScreenshotUI = lazy(() => import("./ScreenshotUI"));

export default function Screenshot() {
  useExpandedNavigationTab();
  const session = useAppSelector(selectCurrentSession);
  const darkTheme = useAppSelector(selectDarkTheme);
  const data = useAppSelector(selectScreenShotData);
  const open = useAppSelector(selectScreenShotOpen);
  const retaking = useRef(false);
  const dispatch = useAppDispatch();
  // The linear renderer never captures 3D panels or moving tracks.
  const omitted = () => (session?.tracks || [])
    .filter(t => t.type === "g3d" || dynamicTypes.has(t.type || ""))
    .map(t => t.options?.label || t.name || t.type || "Untitled track");
  const [otherRows, setOtherRows] = useState(omitted);

  function retake() {
    setOtherRows(omitted());
    retaking.current = true;
    dispatch(updateScreenShotData({}));
    dispatch(updateScreenShotOpen(false));
  }

  useEffect(() => {
    if (retaking.current && !open) {
      retaking.current = false;
      dispatch(updateScreenShotOpen(true));
    }
  }, [dispatch, open]);

  useEffect(() => {
    dispatch(updateScreenShotOpen(true));
    return () => {
      dispatch(updateScreenShotOpen(false));
      dispatch(updateScreenShotData({}));
    };
  }, [dispatch]);

  return (
    <Suspense fallback={<div className="eg-panel-section eg-panel-note" role="status">Loading tool…</div>}>
      <ScreenshotUI
        snapshot={open && data.tracks ? data as Snapshot : null}
        otherRows={otherRows}
        empty={!session?.tracks.length || session.tracks.length === otherRows.length}
        darkTheme={!!darkTheme}
        retake={retake}
      />
    </Suspense>
  );
}
