import React, { useLayoutEffect, useRef } from "react";
import {
  RemoveOption,
  TrackMoreInfo,
  MatplotMenu,
  HicBinSizeNormOptionConfig,
} from "./TrackContextMenu";
import type TrackModel from "../../models/TrackModel";
import "./TrackContextMenu.css";

function ConfigMenuComponent({ menuData, darkTheme }: any) {
  const menuRef = useRef<HTMLDivElement>(null);
  const tracks: TrackModel[] = menuData.tracks;
  const multiple = tracks.length > 1;
  const title = multiple
    ? `${tracks.length} tracks selected`
    : tracks[0]?.options?.label || tracks[0]?.name || "(unnamed track)";
  const flipped = tracks.filter((track) => track.flip).length;
  const mouseX = menuData.viewportX ?? menuData.pageX - window.scrollX;
  const mouseY = menuData.viewportY ?? menuData.pageY - window.scrollY;

  // Keep the menu inside the viewport as settings expand or the window shrinks.
  useLayoutEffect(() => {
    const menu = menuRef.current!;
    const adjust = () => {
      const { width, height } = menu.getBoundingClientRect();
      menu.style.left = Math.max(8, Math.min(mouseX, window.innerWidth - width - 8)) + "px";
      menu.style.top = Math.max(8, Math.min(mouseY, window.innerHeight - height - 8)) + "px";
    };
    adjust();
    const observer = new ResizeObserver(adjust);
    observer.observe(menu);
    window.addEventListener("resize", adjust);
    menu.focus({ preventScroll: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", adjust);
    };
  }, [mouseX, mouseY]);

  return (
    <div
      className="TrackContextMenu-body"
      data-theme={darkTheme ? "dark" : "light"}
      ref={menuRef}
      role="dialog"
      aria-label={`Track settings for ${title}`}
      tabIndex={-1}
    >
      <div className="TrackContextMenu-header">
        <strong title={title}>{title}</strong>
        <button type="button" onClick={menuData.onConfigMenuClose} aria-label="Close track settings">
          ×
        </button>
      </div>
      <button
        type="button"
        className="TrackContextMenu-action TrackContextMenu-flip"
        aria-label="Flip vertically"
        aria-pressed={flipped === 0 ? false : flipped === tracks.length ? true : "mixed"}
        onClick={menuData.onFlip}
      >
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
          <path d="M2 1v5h12L2 1Z" />
          <path d="M2 15v-5h12L2 15Z" fill="none" stroke="currentColor" strokeLinejoin="round" />
          <path d="M0 8h16" stroke="currentColor" strokeDasharray="2 2" />
        </svg>
        Flip vertically
        {flipped > 0 && (
          <span>{flipped === tracks.length ? "✓ Flipped" : `${flipped} flipped`}</span>
        )}
      </button>
      <HicBinSizeNormOptionConfig
        tracks={tracks}
        fileInfos={menuData.fileInfos}
        onOptionSet={menuData.onConfigChange}
      />
      {menuData.items.map((MenuComponent: any, index: number) => (
        <MenuComponent
          key={index}
          optionsObjects={menuData.configOptions}
          onOptionSet={menuData.onConfigChange}
          trackId={menuData.trackId}
          basePerPixel={menuData.basePerPixel}
        />
      ))}
      {tracks.length === 1 && <TrackMoreInfo track={tracks[0]} />}
      <MatplotMenu tracks={tracks} onApplyMatplot={menuData.handleAdd} />
      <RemoveOption
        onClick={menuData.handleDelete}
        trackId={menuData.configOptions.map((item: any) => item.trackId)}
        numTracks={tracks.length}
      />
    </div>
  );
}

export default React.memo(ConfigMenuComponent);
