import React, { lazy, Suspense, useMemo, useState, type ChangeEvent } from "react";
import { scatterPlotPoints, type ScatterPlotData } from "./plotData";
import { isPlotTrack, plotRegions, readPlotTrack } from "@/lib/regionPlot";
import {
  HELP_LINKS,
  ColorPicker,
  RegionSet,
  GenomeSerializer,
} from "wuepgg3-track";

import Button from "@/components/ui/button/Button";
import "./AppForms.css";

// Local Imports
import RegionSetSelector from "./region-set/RegionSetSelector";

// Custom Hooks
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";
import useExpandedNavigationTab from "../../../../../lib/hooks/useExpandedNavigationTab";

// Redux
import { selectCurrentSession } from "@/lib/redux/slices/browserSlice";
import { useAppSelector } from "@/lib/redux/hooks";

const Plot = lazy(() => import("./Plot"));

const ScatterPlot: React.FC = () => {
  useExpandedNavigationTab();
  const [setName, setSetName] = useState("");
  const [trackIdX, setTrackIdX] = useState("");
  const [trackIdY, setTrackIdY] = useState("");
  const [plotMsg, setPlotMsg] = useState("");
  const [data, setData] = useState<ScatterPlotData | null>(null);
  const [markerColor, setMarkerColor] = useState("blue");
  const [markerSize, setMarkerSize] = useState(12);

  const currentSession = useAppSelector(selectCurrentSession);
  const _genomeConfig = useCurrentGenome();
  const genomeConfig = _genomeConfig
    ? GenomeSerializer.deserialize(_genomeConfig)
    : null;
  const genome = genomeConfig?.genome || null;
  const tracks = useMemo(() => {
    if (currentSession) {
      return currentSession.tracks;
    } else {
      return [];
    }
  }, [currentSession]);

  const sets = useMemo<RegionSet[]>(() => {
    if (currentSession) {
      return (currentSession.regionSets ?? []).map((item) => {
        if (typeof item === "object") {
          const newRegionSet = RegionSet.deserialize(item);
          newRegionSet["id"] = item.id;
          return newRegionSet;
        } else {
          return item;
        }
      });
    } else {
      return [];
    }
  }, [currentSession]);

  const renderRegionList = () => {
    const setList = sets.map((item, index) => (
      <option key={index} value={item.name}>
        {item.name}
      </option>
    ));
    return (
      <select
        value={setName}
        onChange={handleSetChange}
      >
        <option value="">Select region set</option>
        {setList}
      </select>
    );
  };

  const renderTrackXList = () => {
    const trackList = tracks
      .filter(isPlotTrack)
      .map((item, index) => (
        <option key={item.id ?? index} value={item.id}>
          {item.label
            ? item.label
            : item.options && item.options.label
              ? item.options.label
              : item.name
                ? item.name
                : "track position " + index}
        </option>
      ));
    return (
      <select
        value={trackIdX}
        onChange={handleTrackXChange}
      >
        <option value="">Select track</option>
        {trackList}
      </select>
    );
  };

  const renderTrackYList = () => {
    const trackList = tracks
      .filter(isPlotTrack)
      .map((item, index) => (
        <option key={item.id ?? index} value={item.id}>
          {item.label
            ? item.label
            : item.options && item.options.label
              ? item.options.label
              : item.name
                ? item.name
                : "track position " + index}
        </option>
      ));
    return (
      <select
        value={trackIdY}
        onChange={handleTrackYChange}
      >
        <option value="">Select track</option>
        {trackList}
      </select>
    );
  };

  const getScatterPlotData = async () => {
    if (!setName && !trackIdX && !trackIdY) {
      setPlotMsg("Please select a region set and both tracks before plotting.");
      return;
    }
    if (!setName) {
      setPlotMsg("Please select a region set before plotting.");
      return;
    }
    if (!trackIdX || !trackIdY) {
      setPlotMsg("Please select both X and Y tracks before plotting.");
      return;
    }
    setData(null);
    setPlotMsg("Loading...");

    const trackX = getTrackById(trackIdX);
    const trackY = getTrackById(trackIdY);
    if (!isPlotTrack(trackX) || !isPlotTrack(trackY)) {
      setPlotMsg("Track not found. Please re-select your tracks.");
      return;
    }

    const fetchTypeMap = await import("wuepgg3-track/src/getRemoteData/fetchTypeMap")
      .then(module => module.fetchTypeMap, () => null);
    if (!fetchTypeMap) {
      setPlotMsg("Couldn’t load the track readers. Reload the page and try again.");
      return;
    }
    const set = sets.find(item => item.name === setName);
    const flankedFeatures = plotRegions(set, genome);
    if (!flankedFeatures) {
      setPlotMsg("Select a region set with valid intervals for the current genome.");
      return;
    }

    try {
      const xValues = await readPlotTrack(flankedFeatures, trackX, fetchTypeMap[trackX.type]);
      const yValues = await readPlotTrack(flankedFeatures, trackY, fetchTypeMap[trackY.type]);
      const { points, correlation } = scatterPlotPoints(flankedFeatures, xValues, yValues);
      if (!points.length) {
        setPlotMsg("No regions have signal values in both tracks. Try other tracks or a different region set.");
        return;
      }
      setData({
        points,
        correlation,
        xLabel: trackX.label || trackX.options?.label || trackX.name || trackIdX,
        yLabel: trackY.label || trackY.options?.label || trackY.name || trackIdY,
        xColor: trackX.options?.color || "blue",
        yColor: trackY.options?.color || "blue",
      });
      setPlotMsg("");
    } catch {
      setPlotMsg("Couldn’t read the selected tracks. Check that they load and try again.");
    }
  };

  const getTrackById = (id: string) => {
    return tracks.find((track) => track.id === id);
  };

  const handleSetChange = (event: ChangeEvent<HTMLSelectElement>) => {
    setSetName(event.target.value);
  };

  const handleTrackXChange = (event: ChangeEvent<HTMLSelectElement>) => {
    setTrackIdX(event.target.value);
  };

  const handleTrackYChange = (event: ChangeEvent<HTMLSelectElement>) => {
    setTrackIdY(event.target.value);
  };

  const handleMarkerChangeRequest = (e: ChangeEvent<HTMLInputElement>) => {
    const size = Number.parseInt(e.target.value) || 1;
    setMarkerSize(Math.min(100, Math.max(1, size)));
  };

  const renderMarkerSizeInput = () => {
    return (
      <label className="eg-app-field">
        Marker size
        <input
          type="number"
          id="markerSize"
          step="1"
          min="1"
          max="100"
          value={markerSize}
          onChange={handleMarkerChangeRequest}
        />
      </label>
    );
  };
  if (!currentSession) return null;
  if (!sets.length) return <RegionSetSelector />;

  return (
    <div className="eg-app-form">
      <div className="eg-panel-section">
        <div className="eg-app-row eg-app-plot-fields">
          <label className="eg-app-field">
            Region set
            {renderRegionList()}
          </label>
          <label className="eg-app-field">
            Numerical track (X-axis)
            {renderTrackXList()}
          </label>
          <label className="eg-app-field">
            Numerical track (Y-axis)
            {renderTrackYList()}
          </label>
        </div>
        <p>
          Choose two bigWig or bedGraph tracks from your current view.{" "}
          <a href={HELP_LINKS.numerical} target="_blank" rel="noopener noreferrer">
            Numerical track guide
          </a>
        </p>
      </div>
      <div className="eg-panel-section">
        <div className="eg-app-row eg-app-plot-options">
          {renderMarkerSizeInput()}
          <ColorPicker color={markerColor} label="Marker color" onChange={({ hex }) => setMarkerColor(hex)} />
        </div>
        <p>Each point compares the mean values of the two tracks in one region.</p>
        <div className="eg-app-row">
          <Button disabled={plotMsg === "Loading..."} onClick={getScatterPlotData}>Plot</Button>
          {plotMsg && (
            <span role={plotMsg === "Loading..." ? "status" : "alert"}>{plotMsg}</span>
          )}
        </div>
      </div>
      {data && (
        <div className="eg-app-preview">
          <Suspense fallback={<div role="status">Loading tool…</div>}>
            <Plot {...data} kind="scatter" color={markerColor} size={markerSize} />
          </Suspense>
        </div>
      )}
    </div>
  );
};

export default ScatterPlot;
