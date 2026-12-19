import { useEffect, useRef } from "react";
import { useSessionData, SessionData } from "../lib/hooks/useSessionData";

interface SessionDataMonitorProps {
  onSessionUpdate?: (data: SessionData | null) => void;
}

/**
 * Internal component that monitors session data and notifies parent via callback.
 * Must be rendered within AppProvider (Redux context).
 */
export default function SessionDataMonitor({ onSessionUpdate }: SessionDataMonitorProps) {
  const sessionData = useSessionData();
  const prevDataRef = useRef<SessionData | null | undefined>(undefined);

  useEffect(() => {
    if (!onSessionUpdate) return;
    const prev = prevDataRef.current;
    if (prev === sessionData) return;
    if (prev && sessionData &&
      prev.title === sessionData.title &&
      prev.genomeName === sessionData.genomeName &&
      prev.viewRegion === sessionData.viewRegion &&
      prev.userViewRegion === sessionData.userViewRegion &&
      prev.tracks === sessionData.tracks
    ) return;
    prevDataRef.current = sessionData;
    onSessionUpdate(sessionData);
  }, [sessionData, onSessionUpdate]);

  return null; // This component doesn't render anything
}
