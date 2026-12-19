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
import RegionSetSelector from "./region-set/RegionSetSelector";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession } from "@/lib/redux/slices/browserSlice";
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";

import useExpandedNavigationTab from "../../../../../lib/hooks/useExpandedNavigationTab";

const Plot = lazy(() => import("./Plot"));

export const NUMERICAL_TRACK_TYPES = ["bigwig", "bedgraph"]; // the front UI we allow any case of types, in TrackModel only lower case

const PLOT_TYPE_DESC = {
  box: "All genes and genomic intervals are tiled together, genes are always from 5' to 3' end, relative to their strands. Track data of each gene are summarized into fixed length vectors, and median value over each data point is plotted.",
  line: "One line is plotted for each gene or item, genes are always from 5' to 3', relative to their strands. Track data of each gene and item are summarized into equal length vectors.",
  heatmap:
    "Each row is plotted for each gene or item, genes are always from 5' to 3', relative to their strands. Track data of each gene and item are summarized into equal length vectors.",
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
        className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-1.5 bg-white dark:bg-dark-surface text-primary dark:text-dark-primary text-base focus:outline-none focus:ring-2 focus:ring-secondary"
      >
        <option value="">-- Select region set --</option>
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
        className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-1.5 bg-white dark:bg-dark-surface text-primary dark:text-dark-primary text-base focus:outline-none focus:ring-2 focus:ring-secondary"
      >
        <option value="">-- Select track --</option>
        {trackList}
      </select>
    );
  };

  const renderPlotTypes = () => {
    return (
      <label className="flex items-center gap-2 text-base text-primary dark:text-dark-primary">
        Plot type:
        <select
          value={plotType}
          onChange={handlePlotTypeChange}
          className="border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-1 bg-white dark:bg-dark-surface text-primary dark:text-dark-primary text-base focus:outline-none"
        >
          <option value="box">box</option>
          <option value="line">line</option>
          <option value="heatmap">heatmap</option>
        </select>
      </label>
    );
  };

  const renderDataPoints = () => {
    return (
      <label className="flex items-center gap-2 text-base text-primary dark:text-dark-primary">
        Data points:
        <select
          value={dataPoints}
          onChange={handleDataPointsChange}
          className="border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-1 bg-white dark:bg-dark-surface text-primary dark:text-dark-primary text-base focus:outline-none"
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
        label="box color"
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
  return (
    <div className="flex flex-col">
      {currentSession && sets && sets.length === 0 ? (
        <>
          <p className="text-base text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-3 mx-4 mt-4 mb-2">
            There is no region set yet, please submit a region set below.
          </p>
          <RegionSetSelector />
        </>
      ) : currentSession ? (
        <>
          <div className="px-4 py-4 flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold text-primary dark:text-dark-primary uppercase tracking-wider">
                1. Region Set
              </p>
              {renderRegionList()}
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold text-primary dark:text-dark-primary uppercase tracking-wider">
                2.{" "}
                <a
                  href={HELP_LINKS.numerical}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 dark:text-blue-400 underline underline-offset-2 normal-case font-normal"
                >
                  Numerical Track
                </a>
              </p>
              {renderTrackList()}
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold text-primary dark:text-dark-primary uppercase tracking-wider">
                3. Plot Options
              </p>
              <div className="flex flex-col gap-2">
                {renderPlotTypes()}
                {renderDataPoints()}
                {plotType === "box" &&
                  Object.keys(data).length > 0 &&
                  renderBoxColorPicker()}
              </div>
            </div>

            <p className="text-sm italic text-primary/60 dark:text-dark-primary/60 leading-relaxed">
              {PLOT_TYPE_DESC[plotType]}
            </p>

            <div className="flex items-center gap-3">
              <Button onClick={getPlotData}>Plot</Button>
              {plotMsg && (
                <span
                  className={`text-base ${
                    plotMsg === "Loading..."
                      ? "text-primary dark:text-dark-primary"
                      : "text-red-600 dark:text-red-400"
                  }`}
                >
                  {plotMsg}
                </span>
              )}
            </div>
          </div>
          <div style={{ marginLeft: "-150px" }}>
            <Suspense fallback={<div role="status">Loading tool…</div>}>
              <Plot data={data[plotType]} layout={layout} config={config} />
            </Suspense>
          </div>
        </>
      ) : (
        <div />
      )}
    </div>
  );
};

export default Geneplot;
