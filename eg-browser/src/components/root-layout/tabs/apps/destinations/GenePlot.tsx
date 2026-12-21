import React, { lazy, Suspense, useMemo, useState } from "react";
import { genePlotRows, type GenePlotData } from "./plotData";
import { isPlotTrack, plotRegions, readPlotTrack } from "@/lib/regionPlot";

import {
  ColorPicker,
  HELP_LINKS,
  RegionSet,
  GenomeSerializer,
} from "wuepgg3-track";

import Button from "@/components/ui/button/Button";
import "./AppForms.css";
import RegionSetSelector from "./region-set/RegionSetSelector";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession } from "@/lib/redux/slices/browserSlice";
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";

import useExpandedNavigationTab from "../../../../../lib/hooks/useExpandedNavigationTab";

const Plot = lazy(() => import("./Plot"));

const PLOT_TYPE_DESC = {
  box: "Each box shows the distribution of track values across regions at one position.",
  line: "Each line shows the track values across one region.",
  heatmap: "Each row shows the track values across one region.",
};

type PlotType = keyof typeof PLOT_TYPE_DESC;

const Geneplot: React.FC = () => {
  useExpandedNavigationTab();
  const [setName, setSetName] = useState("");
  const [trackId, setTrackId] = useState("");
  const [plotType, setPlotType] = useState<PlotType>("box");
  const [plotMsg, setPlotMsg] = useState("");
  const [dataPoints, setDataPoints] = useState(50);
  const [data, setData] = useState<GenePlotData | null>(null);
  const [boxColor, setBoxColor] = useState("rgb(214,12,140)");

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

  const renderTrackList = () => {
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
        value={trackId}
        onChange={handleTrackChange}
      >
        <option value="">Select track</option>
        {trackList}
      </select>
    );
  };

  const renderPlotTypes = () => {
    return (
      <label className="eg-app-field">
        Plot type
        <select
          value={plotType}
          onChange={handlePlotTypeChange}
        >
          <option value="box">Box</option>
          <option value="line">Line</option>
          <option value="heatmap">Heatmap</option>
        </select>
      </label>
    );
  };

  const renderDataPoints = () => {
    return (
      <label className="eg-app-field">
        Data points
        <select
          value={dataPoints}
          onChange={handleDataPointsChange}
        >
          <option value="50">50</option>
          <option value="60">60</option>
          <option value="70">70</option>
          <option value="80">80</option>
          <option value="90">90</option>
          <option value="100">100</option>
        </select>
      </label>
    );
  };

  const getPlotData = async () => {
    if (!setName && !trackId) {
      setPlotMsg("Please select a region set and a track before plotting.");
      return;
    }
    if (!setName) {
      setPlotMsg("Please select a region set before plotting.");
      return;
    }
    if (!trackId) {
      setPlotMsg("Please select a track before plotting.");
      return;
    }
    setData(null);
    setPlotMsg("Loading...");

    const trackModel = getTrackById(trackId);
    if (!isPlotTrack(trackModel)) {
      setPlotMsg("Track not found.");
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
      const signals = await readPlotTrack(flankedFeatures, trackModel, fetchTypeMap[trackModel.type]);
      const rows = genePlotRows(flankedFeatures, signals, dataPoints);
      if (!rows.length) {
        setPlotMsg("No signal values found in these regions. Try another track or region set.");
        return;
      }
      setData({ rows });
      setPlotMsg("");
    } catch {
      setPlotMsg("Couldn’t read the selected track. Check that it loads and try again.");
    }
  };

  const getTrackById = (id: string) => {
    return tracks.find((track) => track.id === id);
  };

  const handleSetChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    setSetName(event.target.value);
  };

  const handleTrackChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    setTrackId(event.target.value);
  };

  const handlePlotTypeChange = (
    event: React.ChangeEvent<HTMLSelectElement>,
  ) => {
    const type = event.target.value;
    if (type !== "box" && type !== "line" && type !== "heatmap") return;
    setPlotType(type);
  };

  const handleDataPointsChange = (
    event: React.ChangeEvent<HTMLSelectElement>,
  ) => {
    setDataPoints(Number.parseInt(event.target.value));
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
            Numerical track
            {renderTrackList()}
          </label>
        </div>
        <p>
          Use a bigWig or bedGraph track from your current view.{" "}
          <a href={HELP_LINKS.numerical} target="_blank" rel="noopener noreferrer">
            Numerical track guide
          </a>
        </p>
      </div>
      <div className="eg-panel-section">
        <div className="eg-app-row eg-app-plot-options">
          {renderPlotTypes()}
          {renderDataPoints()}
          {plotType === "box" && data && (
            <ColorPicker color={boxColor} label="Box color" onChange={({ hex }) => setBoxColor(hex)} />
          )}
        </div>
        <p>
          {PLOT_TYPE_DESC[plotType]} Bins run from 5′ to 3′ on each strand.
          The bin count can vary with region length.
        </p>
        <div className="eg-app-row">
          <Button disabled={plotMsg === "Loading..."} onClick={getPlotData}>Plot</Button>
          {plotMsg && (
            <span role={plotMsg === "Loading..." ? "status" : "alert"}>{plotMsg}</span>
          )}
        </div>
      </div>
      {data && (
        <div className="eg-app-preview">
          <Suspense fallback={<div role="status">Loading tool…</div>}>
            <Plot {...data} kind={plotType} color={boxColor} />
          </Suspense>
        </div>
      )}
    </div>
  );
};

export default Geneplot;
