import { Component, useEffect, useRef, type ReactNode } from "react";
import { LinearDrawingModel, type ITrackModel } from "wuepgg3-track";
import { trackOptionMap } from "wuepgg3-track/src/components/GenomeView/TrackComponents/defaultOptionsMap";
import { getDisplayModeFunction } from "wuepgg3-track/src/components/GenomeView/TrackComponents/displayModeComponentMap";
import { readRow, type Row, type Snapshot } from "./figureSvg";

// Like VerticalDivider, use the full rendered region. The export moves
// these lines with the track when clipping to the visible interval.
function dividerPositions(visData: Snapshot["trackData"][string]["visData"]) {
  if (!visData?.visRegion?.getFeatureSegments) return [];
  const { visRegion, viewWindowRegion, viewWindow } = visData;
  const model = new LinearDrawingModel(viewWindowRegion, viewWindow.getLength());
  const positions: number[] = [];
  let x = 0;
  for (const segment of visRegion.getFeatureSegments()) {
    if (x > 0) positions.push(x);
    x += model.basesToXWidth(segment.getLength());
  }
  return positions;
}

// A renderer that cannot draw a vector version should only exclude its row.
class RowBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

function VectorTrack({ snapshot, track }: { snapshot: Snapshot; track: ITrackModel }) {
  const data = snapshot.trackData[track.id];
  const options = trackOptionMap[track.type || ""];
  if (!data || !options) return null;
  const result = getDisplayModeFunction({
    ...data,
    trackState: { ...data.trackState, viewWindow: snapshot.viewWindow },
    // Live renderers can write to a ref. Never pass the saved numeric height as one.
    svgHeight: undefined,
    getGenePadding: options.getGenePadding,
    ROW_HEIGHT: options.ROW_HEIGHT,
    groupScale: data.trackState.groupScale,
    legendWidth: snapshot.legendWidth,
  });
  return result && "numHidden" in result ? result.component : result;
}

export interface Capture {
  snapshot: Snapshot;
  rows: Row[];
  skipped: string[];
}

// Mount the normal vector renderers just long enough to measure geometry
// and collect axes, labels and plot layers. Scope queries to this instance.
export default function FigureRows({ snapshot, onReady }: {
  snapshot: Snapshot;
  onReady: (capture: Capture) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (!ref.current) return;
      const skipped = [...snapshot.skipped];
      const rows: Row[] = [];
      snapshot.tracks.forEach((track, i) => {
        try {
          const dividers = snapshot.selectedRegionSet
            ? dividerPositions(snapshot.trackData[track.id]?.visData) : [];
          const row = readRow(ref.current!.children[i] as HTMLElement, track, dividers,
            snapshot.trackData[track.id]?.metadataCells);
          if (row) { rows.push(row); return; }
        } catch (err) {
          console.warn("Could not capture track", track.name, err);
        }
        skipped.push(track.options?.label || track.name || "Untitled track");
      });
      onReady({ snapshot, rows, skipped });
    });
    return () => cancelAnimationFrame(frame);
  }, [snapshot, onReady]);

  return (
    <div ref={ref} aria-hidden="true" className="eg-figure-measure">
      {snapshot.tracks.map(track => (
        <div className="Track" key={track.id}>
          <RowBoundary><VectorTrack snapshot={snapshot} track={track} /></RowBoundary>
        </div>
      ))}
    </div>
  );
}
