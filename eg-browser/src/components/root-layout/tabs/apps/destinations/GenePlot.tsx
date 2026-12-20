import React, { useState, useEffect, useMemo } from "react";
import _ from "lodash";
import { lazy, Suspense } from "react";

import {
  ColorPicker,
  COLORS,
  HELP_LINKS,
  ChromosomeInterval,
  NumericalFeature,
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

export const NUMERICAL_TRACK_TYPES = ["bigwig", "bedgraph"]; // the front UI we allow any case of types, in TrackModel only lower case

const PLOT_TYPE_DESC = {
  box: "Each box shows the distribution of track values across regions at one position.",
  line: "Each line shows the track values across one region.",
  heatmap: "Each row shows the track values across one region.",
};

const Geneplot: React.FC = () => {
  useExpandedNavigationTab();
  const [setName, setSetName] = useState("");
  const [trackId, setTrackId] = useState("");
  const [plotType, setPlotType] = useState("box");
  const [plotMsg, setPlotMsg] = useState("");
  const [dataPoints, setDataPoints] = useState(50);
  const [data, setData] = useState<{ [key: string]: any }>({});
  const [showlegend, setShowLegend] = useState(false);
  const [boxColor, setBoxColor] = useState("rgb(214,12,140)");

  useEffect(() => {
    const debouncedChangeBoxColor = _.debounce(changeBoxColor, 250);
    return () => {
      debouncedChangeBoxColor.cancel();
    };
  }, [boxColor]);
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

  const sets = useMemo(() => {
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
      .filter((item) =>
        NUMERICAL_TRACK_TYPES.includes(item.type ? item.type : ""),
      )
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
    setPlotMsg("Loading...");

    const trackModel = getTrackById(trackId);
    if (!trackModel) {
      setPlotMsg("Track not found.");
      return;
    }
    // const trackConfig = getTrackConfig(trackModel);

    const fetchTypeMap = await import("wuepgg3-track/src/getRemoteData/fetchTypeMap")
      .then(module => module.fetchTypeMap, () => null);
    if (!fetchTypeMap) {
      setPlotMsg("Couldn’t load the track readers. Reload the page and try again.");
      return;
    }
    const set = getSetByName(setName);

    const flankedFeatures = set.features.map((feature) =>
      set.flankingStrategy.makeFlankedFeature(feature, set.genome),
    );

    const rawData = await Promise.all(
      flankedFeatures.map((item, index) =>
        fetchTypeMap[trackModel.type]({
          nav: [
            {
              chr: item.locus.chr,
              start: item.locus.start,
              end: item.locus.end,
            },
          ],
          trackModel,
        }),
      ),
    );

    // Each fetch result is grouped per locus as { chr, data: [record, ...] },
    // so flatten the groups and read the locus off the group (bigwig) or the
    // record itself (tabix/bedgraph). Coerce the value to a number because
    // bedgraph records keep it as a string in column [3].
    let data = rawData.map((groups) => {
      return groups.flatMap((group: any) =>
        (group.data ?? []).map((record: any) => {
          const chr = record.chr ?? group.chr;
          const newChrInt = new ChromosomeInterval(
            chr,
            record.start,
            record.end,
          );
          const rawValue =
            record.score !== undefined ? record.score : record["3"];
          return new NumericalFeature("", newChrInt).withValue(
            Number(rawValue),
          );
        }),
      );
    });

    // const data = rawData.map((raw) => trackConfig.formatData(raw));
    const binned = flankedFeatures.map((feature, idx) => {
      const step = Math.round(
        (feature.locus.end - feature.locus.start) / dataPoints,
      );
      const lefts = _.range(
        feature.locus.start,
        feature.locus.end - step / 2,
        step,
      );
      const rights = [
        ...lefts.slice(0, -1).map((x) => x + step),
        feature.locus.end,
      ];

      const bins = _.unzip([lefts, rights]);

      return groupDataToBins(data[idx], bins, rights);
    });

    const adjusted = binned.map((d, i) =>
      flankedFeatures[i].getIsForwardStrand()
        ? d.slice()
        : _.reverse(d.slice()),
    );
    const featureNames = flankedFeatures.map((feature) => feature.getName());
    const plotData = _.zip(...adjusted);

    const boxData = plotData.map((d, i) => ({
      y: d,
      type: "box",
      name: `${i + 1}`,
      marker: {
        color: boxColor,
      },
    }));
    const lineData = adjusted.map((d, i) => ({
      type: "scatter",
      x: _.range(1, d.length + 1),
      y: d,
      mode: "lines",
      name: featureNames[i],
      line: {
        dash: "solid",
        width: 2,
        color: COLORS[i],
      },
    }));
    const heatmapData = [
      {
        z: adjusted,
        x: _.range(1, adjusted[0].length + 1),
        y: featureNames,
        type: "heatmap",
      },
    ];

    setData({
      box: boxData,
      line: lineData,
      heatmap: heatmapData,
    });
    setPlotMsg("");
  };

  const groupDataToBins = (data, bins, rights) => {
    const indexes = data.map((d) =>
      Math.min(_.sortedIndex(rights, d.locus.end), bins.length - 1),
    );
    let results = Array.from({ length: bins.length }, () => 0);

    data.forEach(
      (d, i) => (results[indexes[i]] += d.locus.getLength() * d.value),
    );
    return results.map((d, i) => d / (bins[i][1] - bins[i][0]));
  };

  const getTrackById = (id: string) => {
    return tracks.find((track) => track.id === id);
  };

  const getSetByName = (name) => {
    const curSet = sets.find((set) => set.name === name);
    curSet.genome = genome;
    return curSet;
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
    setPlotType(event.target.value);
    setShowLegend(event.target.value === "line");
  };

  const handleDataPointsChange = (
    event: React.ChangeEvent<HTMLSelectElement>,
  ) => {
    setDataPoints(Number.parseInt(event.target.value));
  };

  const changeBoxColor = (color) => {
    const boxData = data.box.map((d) => ({
      ...d,
      marker: { color: color.hex },
    }));
    setData({ ...data, box: boxData });
    setBoxColor(color.hex);
  };

  const renderBoxColorPicker = () => {
    return (
      <ColorPicker
        color={boxColor}
        label="Box color"
        onChange={changeBoxColor}
      />
    );
  };

  const layout = {
    width: 900,
    height: 600,
    showlegend,
    margin: {
      l: 180,
    },
  };
  const config: React.ComponentProps<typeof Plot>["config"] = {
    toImageButtonOptions: {
      format: "svg",
      filename: "gene_plot",
      height: 600,
      width: 900,
      scale: 1,
    },
    displaylogo: false,
    responsive: true,
    modeBarButtonsToRemove: ["select2d", "lasso2d", "toggleSpikelines"],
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
          {plotType === "box" && data.box && renderBoxColorPicker()}
        </div>
        <p>
          {PLOT_TYPE_DESC[plotType]} Regions use the same number of bins, oriented
          from 5′ to 3′ for each strand.
        </p>
        <div className="eg-app-row">
          <Button onClick={getPlotData}>Plot</Button>
          {plotMsg && (
            <span role={plotMsg === "Loading..." ? "status" : "alert"}>{plotMsg}</span>
          )}
        </div>
      </div>
      {data[plotType] && (
        <div className="eg-app-preview">
          <Suspense fallback={<div role="status">Loading tool…</div>}>
            <Plot data={data[plotType]} layout={layout} config={config} />
          </Suspense>
        </div>
      )}
    </div>
  );
};

export default Geneplot;
