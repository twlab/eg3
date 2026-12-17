import _ from "lodash";
import "./TrackContextMenu.css";
import { CopyToClip } from "../../components/GenomeView/TrackComponents/commonComponents/CopyToClipboard";
import React from "react";
import { niceCount, variableIsObject } from "../../models/util";
import SelectConfig from "./SelectConfig";
import { getTrackConfig } from "../config-menu-models.tsx/getTrackConfig";
export const NUMERRICAL_TRACK_TYPES = ["bigwig", "bedgraph"]; // the front UI we allow any case of types, in TrackModel only lower case

export function MatplotMenu(props) {
  const numTracks = props.tracks.length;
  if (numTracks === 1) {
    return null;
  }
  const trackTypes = props.tracks.map((tk) => tk.type);
  if (trackTypes.some((type) => !NUMERRICAL_TRACK_TYPES.includes(type))) {
    return null;
  }
  return (
    <button
      type="button"
      className="TrackContextMenu-action"
      onClick={() => props.onApplyMatplot(props.tracks, "matplot")}
    >
      Apply matplot
    </button>
  );
}
export function RemoveOption(props) {
  return (
    <button
      type="button"
      onClick={() => props.onClick(props.trackId)}
      className="TrackContextMenu-action TrackContextMenu-remove"
    >
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"
        fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
        <path d="M2 4h12M6 4V2h4v2M4 4l.7 10h6.6L12 4M7 6v6M9 6v6" />
      </svg>
      {props.numTracks > 1 ? `Remove ${props.numTracks} tracks` : "Remove track"}
    </button>
  );
}

export function HicBinSizeNormOptionConfig(props) {
  const { tracks, fileInfos, onOptionSet } = props;

  const trackConfigs = tracks.map(getTrackConfig);

  const isHicTracks = tracks.map((track) => track.type === "hic");

  if (!_.every(isHicTracks, Boolean)) {
    return null;
  }
  const optionsObjects = trackConfigs.map((config) => config.getOptions());
  const allResolutions: Array<any> = [],
    allNormOptions: Array<any> = [];
  if (fileInfos) {
    Object.keys(fileInfos).forEach((trackId) => {
      if (!fileInfos[trackId]) {
        return;
      }
      allResolutions.push(fileInfos[trackId].resolutions);
      allNormOptions.push(fileInfos[trackId].normOptions);
    });
  }

  const commonResolutions = _.intersection(...allResolutions);
  const commonNormOptions = _.intersection(...allNormOptions);
  const commonResolutionsObj = { AUTO: 0 },
    commonNormOptionsObj = { NONE: "NONE" };
  commonResolutions.forEach(
    (r) => (commonResolutionsObj[niceCount(r as number)] = r),
  );
  commonNormOptions.forEach((r) => (commonNormOptionsObj[r as string] = r));
  return (
    <>
      <SelectConfig
        optionName="binSize"
        label="Bin size:"
        defaultValue={commonResolutionsObj.AUTO}
        choices={commonResolutionsObj}
        optionsObjects={optionsObjects}
        onOptionSet={onOptionSet}
      />
      <SelectConfig
        optionName="normalization"
        label="Normalization"
        defaultValue={commonNormOptionsObj.NONE}
        choices={commonNormOptionsObj}
        optionsObjects={optionsObjects}
        onOptionSet={onOptionSet}
      />
    </>
  );
}
export function ObjectAsTable(props) {
  const { title, content } = props;
  if (typeof content === "string") {
    return <div>{content}</div>;
  }
  const rows = Object.entries(content).map((values, idx) => {
    let tdContent;
    if (React.isValidElement(values[1])) {
      tdContent = values[1];
    } else if (variableIsObject(values[1])) {
      tdContent = <ObjectAsTable content={values[1]} />;
    } else {
      tdContent = Array.isArray(values[1]) ? values[1].join(" > ") : values[1];
    }
    return (
      <tr key={idx}>
        <td>{values[0]}</td>
        <td>{tdContent}</td>
      </tr>
    );
  });
  const tableTitle = title ? <h6>{title}</h6> : "";
  return (
    <React.Fragment>
      {tableTitle}
      <table className="table table-sm table-striped">
        <tbody>{rows}</tbody>
      </table>
    </React.Fragment>
  );
}
export function TrackMoreInfo(props) {
  const track = props.track;
  let info: Array<any> = [];
  if (track.details) {
    info.push(
      <div key="details">
        <ObjectAsTable title="Details" content={track.details} />
      </div>,
    );
  }
  if (track.url) {
    info.push(
      <div key="url">
        <h6>
          URL <CopyToClip value={track.url} />
        </h6>
        <p className="TrackContextMenu-URL">{track.url}</p>
      </div>,
    );
  }
  if (track.indexUrl) {
    info.push(
      <div key="indexUrl">
        <h6>
          Index URL <CopyToClip value={track.indexUrl} />
        </h6>
        <p className="TrackContextMenu-URL">{track.indexUrl}</p>
      </div>,
    );
  }
  if (track.metadata) {
    info.push(
      <div key="metadata">
        <ObjectAsTable title="Metadata" content={track.metadata} />
      </div>,
    );
  }
  return (
    <details className="TrackContextMenu-info">
      <summary>More information</summary>
      <div className="TrackContextMenu-item">{info}</div>
    </details>
  );
}
