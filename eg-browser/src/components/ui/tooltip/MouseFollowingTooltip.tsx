import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useAppSelector, useAppDispatch } from "@/lib/redux/hooks";
import { selectToolState } from "@/lib/redux/slices/utilitySlice";
import { Tool } from "wuepgg3-track";
import {
  selectCurrentSession,
  selectCurrentSessionId,
  updateCurrentSession,
} from "../../../lib/redux/slices/browserSlice";

interface MousePosition {
  x: number;
  y: number;
}

const MouseFollowingTooltip: React.FC = () => {
  const [mousePosition, setMousePosition] = useState<MousePosition>({
    x: 0,
    y: 0,
  });

  const currentSession = useAppSelector(selectCurrentSession);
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

  // Track mouse movement
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      setMousePosition({ x: e.clientX, y: e.clientY });
    };

    document.addEventListener("mousemove", handleMouseMove);
    return () => document.removeEventListener("mousemove", handleMouseMove);
  }, []);

  useEffect(() => {
    if (!sessionId) {
      // Tool state is managed in Redux; nothing to do here
    }
  }, [sessionId]);

  const toolName = getToolName();

  // Count selected tracks
  const selectedTracksCount =
    currentSession?.tracks?.filter((track) => track.isSelected).length || 0;

  // Show tooltip only for toggle tools that have a cursor interaction role
  const shouldShow = toolName !== null;

  return (
    <AnimatePresence>
      {shouldShow && sessionId && (
        <motion.div
          className="fixed z-[9999] pointer-events-none select-none"
          style={{
            left: mousePosition.x + 16,
            top: mousePosition.y - 10,
          }}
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
            if (currentSession) {
              const updatedTracks = currentSession.tracks.map((track) => ({
                ...track,
                isSelected: false,
              }));

              dispatch(
                updateCurrentSession({
                  ...currentSession,
                  tracks: updatedTracks,
                })
              );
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
