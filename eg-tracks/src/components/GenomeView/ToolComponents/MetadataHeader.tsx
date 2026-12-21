import React, { useEffect, useRef, useState } from "react";
import "./MetadataHeader.css";
import type TrackModel from "../../../models/TrackModel";
import { metadataValue } from "./metadataValue";

interface MetadataHeaderProps {
  terms: string[];
  windowWidth: number;
  padding?: number;
  tracks: TrackModel[];
  onTermValueClick: (term: string, value: string) => void;
}

const MetadataHeader: React.FC<MetadataHeaderProps> = ({
  terms, windowWidth, padding, tracks, onTermValueClick,
}) => {
  const [activeTerm, setActiveTerm] = useState<string | null>(null);
  const [popupPos, setPopupPos] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!activeTerm) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setActiveTerm(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside, true);
    return () =>
      document.removeEventListener("mousedown", handleClickOutside, true);
  }, [activeTerm]);

  // The popup opens under the cursor and closes as soon as the mouse moves off it,
  // so it never lingers in place blocking a click. A small margin gives a bit of
  // slack so a tiny jitter right after opening doesn't dismiss it.
  // Listen in the capture phase: the genome view's drag/navigation handlers call
  // stopPropagation() on mousemove, so a bubble-phase listener would stop firing
  // once the cursor moves over the tracks.
  useEffect(() => {
    if (!activeTerm) return;
    const handleMove = (e: MouseEvent) => {
      const el = dropdownRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const margin = 12;
      if (
        e.clientX < rect.left - margin ||
        e.clientX > rect.right + margin ||
        e.clientY < rect.top - margin ||
        e.clientY > rect.bottom + margin
      ) {
        setActiveTerm(null);
      }
    };
    document.addEventListener("mousemove", handleMove, true);
    return () => document.removeEventListener("mousemove", handleMove, true);
  }, [activeTerm]);

  function getValuesForTerm(term: string) {
    const values = new Set<string>();
    for (const track of tracks) {
      const { name } = metadataValue(track.metadata?.[term]);
      if (name) values.add(name);
    }
    return Array.from(values);
  }

  const termWidth = 15;
  const totalContentWidth = Math.max(
    terms.length * termWidth + (padding ? padding * 2 : 10),
    windowWidth * 0.15,
  );

  return (
    <div
      style={{
        display: "flex",
        justifyContent: "flex-end",
        alignItems: "center",
        width: `${totalContentWidth}px`,
        flexShrink: 0,
      }}
    >
      <div className="MetadataHeader-container">
        <ul className="MetadataHeader-terms">
          {terms.map((term) => {
            const values = getValuesForTerm(term);
            const isActive = activeTerm === term;
            const left = Math.max(8, Math.min(popupPos.x - 18, window.innerWidth - 188));
            const height = Math.min(34 + values.length * 28, window.innerHeight / 2);
            const top = Math.max(8, Math.min(popupPos.y - 14, window.innerHeight - height - 8));
            return (
              <li key={term} style={{ width: termWidth, fontSize: termWidth * 0.75 }}
                onBlur={e => {
                  if (isActive && !e.currentTarget.contains(e.relatedTarget)) setActiveTerm(null);
                }}
                onKeyDown={e => {
                  if (isActive && e.key === "Escape") {
                    e.stopPropagation();
                    setActiveTerm(null);
                    e.currentTarget.querySelector("button")?.focus();
                  }
                }}>
                <button type="button" className="eg-metadata-heading"
                  disabled={!values.length} aria-expanded={isActive}
                  title={values.length ? `Select tracks by "${term}"` : term}
                  onClick={e => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setPopupPos(e.detail ? { x: e.clientX, y: e.clientY } : { x: rect.left, y: rect.bottom });
                    setActiveTerm(isActive ? null : term);
                  }}>
                  {term}
                </button>
                {isActive && (
                  <div className="eg-metadata-values" ref={dropdownRef} style={{ left, top }}>
                    <div>{term}</div>
                    {values.map(value => (
                      <button type="button" key={value} onClick={e => {
                        e.stopPropagation();
                        e.currentTarget.closest("li")?.querySelector("button")?.focus();
                        setActiveTerm(null);
                        onTermValueClick(term, value);
                      }}>
                        {value}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
};

export default MetadataHeader;
