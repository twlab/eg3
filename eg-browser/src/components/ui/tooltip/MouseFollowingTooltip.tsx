import React, { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence, useMotionValue } from "framer-motion";
import { useAppSelector, useAppDispatch } from "@/lib/redux/hooks";
import { selectToolState } from "@/lib/redux/slices/utilitySlice";
import { Tool } from "wuepgg3-track";
import {
  selectCurrentSession,
  selectCurrentSessionId,
  updateCurrentSession,
} from "../../../lib/redux/slices/browserSlice";

const MouseFollowingTooltip: React.FC = () => {
  const [showCursor, setShowCursor] = useState(false);
  const left = useMotionValue(16);
  const top = useMotionValue(-10);
  const tracks = useAppSelector(state => selectCurrentSession(state)?.tracks);
  const sessionId = useAppSelector(selectCurrentSessionId);
  const toolState = useAppSelector(selectToolState);
  const dispatch = useAppDispatch();

  // Get display name for the active tool
  const getToolName = (): string | null => {
    // Check toggle tool first
    switch (toolState.tool) {
      case Tool.Zoom:
        return "Zoom Tool";
      case Tool.Reorder:
        return "Reorder Tool";
      case Tool.ReorderMany:
        return "Reorder Many Tool";
      case Tool.Highlight:
        return "Highlight Tool";
      case Tool.highlightMenu:
        return "Highlight Menu";
      default:
        break;
    }
    return null;
  };

  // Keep the cursor position ready for keyboard shortcuts without rendering
  // the selection notice or recounting every track on each mouse move.
  useEffect(() => {
    if (!sessionId) return;
    // A tap can also emit a compatibility mousemove. Only a real pointer
    // with a cursor should display the desktop shortcut beside it.
    const handlePointer = (e: PointerEvent) => {
      const mouse = e.pointerType === "mouse";
      if (mouse !== showCursor) setShowCursor(mouse);
      if (!mouse) return;
      left.set(e.clientX + 16);
      top.set(e.clientY - 10);
    };

    document.addEventListener("pointerdown", handlePointer, true);
    document.addEventListener("pointermove", handlePointer, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointer, true);
      document.removeEventListener("pointermove", handlePointer, true);
    };
  }, [sessionId, left, top, showCursor]);

  const toolName = getToolName();

  // Count selected tracks
  const selectedTracksCount = useMemo(
    () => tracks?.filter(track => track.isSelected).length ?? 0, [tracks],
  );

  // Show tooltip only for toggle tools that have a cursor interaction role
  const shouldShow = showCursor && toolName !== null;

  return (
    <AnimatePresence>
      {shouldShow && sessionId && (
        <motion.div
          className="fixed z-[9999] pointer-events-none select-none"
          style={{ left, top }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 0.7 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
        >
          <div className="text-gray-700 dark:text-gray-300 text-sm whitespace-nowrap">
            <div className="flex flex-col gap-1">
              <span>{toolName}</span>
              <span className="text-xs opacity-60">Press Esc to unselect</span>
            </div>
          </div>
        </motion.div>
      )}

      {/* Indicator for selected tracks */}
      {selectedTracksCount > 0 && sessionId && (
        <motion.button
          type="button"
          title="Shift-click tracks to change the selection. Click here to clear it."
          className="track-selection-notice absolute bottom-2 left-1/2 -translate-x-1/2 z-[999] flex items-center gap-3 whitespace-nowrap rounded border border-gray-400 bg-white px-3 py-1 text-sm text-gray-900 shadow-sm dark:bg-gray-800 dark:text-white"
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 0.9, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.2 }}
          onClick={() => {
            if (tracks) {
              dispatch(updateCurrentSession({
                tracks: tracks.map(track => track.isSelected ? { ...track, isSelected: false } : track),
              }));
            }
          }}
        >
          <span>{selectedTracksCount} {selectedTracksCount === 1 ? "track" : "tracks"} selected</span>
          <span className="text-blue-700 underline dark:text-blue-200">Clear</span>
        </motion.button>
      )}
    </AnimatePresence>
  );
};

export default MouseFollowingTooltip;
