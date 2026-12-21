import { needsFullBrowser } from "wuepgg3-track/src/lib/browserFeatures";
import { useNavigation } from "@/components/core-navigation/NavigationStack";
import { localPairs } from "@/lib/localPairs";
import { TrackFileInput } from "@/components/ui/input/FileInput";
import "./TrackImport.css";
import Button from "@/components/ui/button/Button";
import TabView from "@/components/ui/tab-view/TabView";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession } from "@/lib/redux/slices/browserSlice";
import { updateCurrentSession } from "@/lib/redux/slices/browserSlice";
import { generateUUID, isSupportedTrackType } from "wuepgg3-track";
import React, { useMemo } from "react";
import JSON5 from "json5";

import { readFileAsText, TrackModel } from "wuepgg3-track";

import useMidSizeNavigationTab from "@/lib/hooks/useMidSizeNavigationTab";
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";

export default function LocalTracks() {
  return (
    <TabView
      tabs={[
        {
          label: "Add Local Track",
          value: "add-tracks",
          component: <AddLocalTracks />,
        },
        {
          label: "Add Local Hub",
          value: "add-hub",
          component: <AddLocalHub />,
        },
      ]}
    />
  );
}

// MARK: - Add Local Tracks

interface TrackOptions {
  [key: string]: unknown;
}

interface LocalTrackState {
  type: string;
  files: File[];
  options?: TrackOptions;
  indexSuffix: string;
  metadata: {
    genome: string;
  };
  msg?: { text: string; error?: boolean };
}

const ONE_TRACK_FILE_LIST = [
  "bigwig",
  "bigbed",
  "biggenepred",
  "hic",
  "biginteract",
  "g3d",
  "dynseq",
  "rgbpeak",
]; // all lower case

function AddLocalTracks() {
  useMidSizeNavigationTab();

  const { push } = useNavigation();
  const currentSession = useAppSelector(selectCurrentSession);
  const dispatch = useAppDispatch();
  const _genomeConfig = useCurrentGenome();
  const [trackState, setTrackState] = React.useState<LocalTrackState>({
    type: "bigWig",
    files: [],
    indexSuffix: ".tbi",
    metadata: { genome: currentSession?.genomeId ?? "" },
  });

  const genomesInSession = useMemo(() => {
    const querySet = new Set<string>();
    if (
      currentSession &&
      _genomeConfig &&
      (currentSession.genomeId === _genomeConfig.name ||
        currentSession.genomeId === _genomeConfig.id)
    ) {
      querySet.add(currentSession.genomeId);
      for (const track of currentSession.tracks) {
        if (track?.type === "genomealign" && track?.querygenome) {
          querySet.add(track.querygenome);
        } else if (track?.type === "genomealign" && track?.metadata?.genome) {
          querySet.add(track.metadata.genome);
        }
      }
    }
    return Array.from(querySet);
  }, [_genomeConfig, currentSession]);

  const handleTypeChange = (type: string) => {
    const indexSuffix = type.toLowerCase() === "bam" ? ".bai" : ".tbi";
    setTrackState((prev) => ({ ...prev, type, indexSuffix, msg: undefined }));
  };

  const handleTrackGenomeChange = (genome: string) => {
    setTrackState((prev) => ({
      ...prev,
      metadata: { ...prev.metadata, genome },
    }));
  };

  const handleFileChange = (files: File[]) => {
    setTrackState((prev) => ({ ...prev, files, msg: undefined }));
  };

  const handleOptionsChange = (value: string) => {
    try {
      const options = JSON5.parse(value) as TrackOptions;
      setTrackState((prev) => ({ ...prev, options }));
    } catch (error) {
      // Ignore invalid JSON
      setTrackState((prev) => ({ ...prev, options: undefined }));
    }
  };

  const refBed = trackState.type.toLowerCase() === "refbed";
  const handleSubmit = () => {
    const { files } = trackState;
    let tracks: TrackModel[] = [];
    if (!files.length) {
      setTrackState((prev) => ({ ...prev, msg: { text: "Please select files", error: true } }));
      return;
    }

    if (ONE_TRACK_FILE_LIST.includes(trackState.type.toLowerCase())) {
      tracks = files.map(
        (file) =>
          new TrackModel({
            type: trackState.type,
            url: "",
            fileObj: file,
            name: file.name,
            label: file.name,
            files: undefined,
            options: trackState.options ? trackState.options : {},
            metadata: { genome: trackState.metadata.genome },
            id: generateUUID(),
          })
      );
    } else {
      const matchingFiles = localPairs(files, trackState.indexSuffix, refBed);
      if (matchingFiles.length === 0) {
        setTrackState((prev) => ({
          ...prev,
          msg: { text: "Please select both track and index files", error: true },
        }));
        return null;
      }

      if (refBed && matchingFiles.flat().length !== files.length) {
        setTrackState(prev => ({ ...prev, msg: {
          text: "Match each .gz file with its .gz.tbi and optional .gz.names.tsv.gz file.", error: true,
        } }));
        return;
      }
      tracks = matchingFiles.map(([data, index, names]) =>
        new TrackModel({
          type: trackState.type,
          url: "",
          fileObj: data,
          name: data.name,
          label: data.name,
          files: names ? [data, index, names] : [data, index],
          metadata: { genome: trackState.metadata.genome },
          id: generateUUID(),
          options: trackState.options ?? {},
        }),
      );
    }

    dispatch(
      updateCurrentSession({
        tracks: [...currentSession!.tracks, ...tracks],
      })
    );
    setTrackState((prev) => ({ ...prev, msg: { text: "Track added successfully" } }));
  };

  const singleFile = ONE_TRACK_FILE_LIST.includes(trackState.type.toLowerCase());

  return (
    <div className="eg-import">
      <label className="eg-import-field">
        <span>Track type</span>
        <SelectTrackType
          selectedType={trackState.type}
          onTypeChange={handleTypeChange}
        />
      </label>

      <div className="eg-import-field">
        <h3>Track file</h3>
        <TrackFileInput
          label="Choose files or drop them here"
          hint={singleFile
            ? `Select one or more ${trackState.type} files.`
            : refBed ? "Include the .gz and .gz.tbi files. Add .gz.names.tsv.gz to enable gene search."
            : `Include each ${trackState.type} file and its matching ${trackState.indexSuffix} index.`}
          files={trackState.files}
          invalid={trackState.msg?.error}
          onFilesChange={handleFileChange}
        />
        {refBed && <p className="eg-import-hint">
          Starting with GTF or GFF3?{" "}
          <button type="button" className="eg-import-link" onClick={() => push({ path: "build-gene-track" })}>
            Build a searchable track
          </button>
        </p>}
      </div>

      <label className="eg-import-field">
        <span>Assembly</span>
        {genomesInSession.length > 0 ? (
          <select
            value={trackState.metadata.genome || genomesInSession[0]}
            onChange={e => handleTrackGenomeChange(e.target.value)}
          >
            {genomesInSession.map(genome => (
              <option key={genome} value={genome}>{genome}</option>
            ))}
          </select>
        ) : (
          <span className="eg-import-hint">No assemblies in this session.</span>
        )}
      </label>

      <label className="eg-import-field">
        <span>Options <span className="eg-import-hint">(optional JSON)</span></span>
        <textarea
          rows={2}
          placeholder='{ "color": "blue", "height": 20 }'
          onChange={e => handleOptionsChange(e.target.value)}
        />
      </label>

      <div className="eg-import-actions">
        {trackState.msg && (
          <p role={trackState.msg.error ? "alert" : "status"} className={trackState.msg.error ? "eg-import-error" : undefined}>
            {trackState.msg.text}
          </p>
        )}
        <Button onClick={handleSubmit}>Add Track</Button>
      </div>
    </div>
  );
}

interface SelectTrackTypeProps {
  selectedType: string;
  onTypeChange: (type: string) => void;
}

function SelectTrackType({ selectedType, onTypeChange }: SelectTrackTypeProps) {
  return (
    <select
      aria-required="true"
      value={selectedType}
      onChange={(e) => onTypeChange(e.target.value)}
    >
      <optgroup label="Select only the track file (can select many)">
        <option value="bigWig">bigWig — {TYPES_DESC.bigWig}</option>
        <option value="bigBed">bigBed — {TYPES_DESC.bigBed}</option>
        <option value="rgbpeak">rgbpeak — {TYPES_DESC.rgbpeak}</option>
        <option value="bigGenePred">bigGenePred — {TYPES_DESC.bigGenePred}</option>
        <option value="hic">HiC — {TYPES_DESC.hic}</option>
        <option value="bigInteract">bigInteract — {TYPES_DESC.bigInteract}</option>
        <option value="dynseq">dynseq — {TYPES_DESC.dynseq}</option>
        {!needsFullBrowser("g3d") && <option value="g3d">G3D — {TYPES_DESC.g3d}</option>}
      </optgroup>
      <optgroup label="Select track + index file (1 pair at a time)">
        <option value="bedGraph">bedGraph — {TYPES_DESC.bedGraph}</option>
        <option value="methylC">methylC — {TYPES_DESC.methylC}</option>
        <option value="modbed">modbed — {TYPES_DESC.modbed}</option>
        <option value="categorical">categorical — {TYPES_DESC.categorical}</option>
        <option value="bed">bed — {TYPES_DESC.bed}</option>
        <option value="pairwise">pairwise — {TYPES_DESC.pairwise}</option>
        <option value="snv">snv — {TYPES_DESC.snv}</option>
        <option value="snv2">snv2 — {TYPES_DESC.snv2}</option>
        <option value="omero4dn">omero4dn — {TYPES_DESC.omero4dn}</option>
        <option value="vcf">vcf — {TYPES_DESC.vcf}</option>
        <option value="refBed">refBed — {TYPES_DESC.refBed}</option>
        <option value="longrange">longrange — {TYPES_DESC.longrange}</option>
        <option value="longrangecolor">longrangecolor — {TYPES_DESC.longrangecolor}</option>
        <option value="qbed">qBED — {TYPES_DESC.qBED}</option>
        <option value="bam">BAM — {TYPES_DESC.bam}</option>
      </optgroup>
    </select>
  );
}

// MARK: - Add Local Hub

function AddLocalHub() {
  useMidSizeNavigationTab();
  const session = useAppSelector(selectCurrentSession);
  const dispatch = useAppDispatch();
  const [error, setError] = React.useState("");
  const [added, setAdded] = React.useState(0);

  const handleFileChange = async (fileList: File[]) => {
    setError("");
    setAdded(0);
    const hubFile = fileList.find(file => file.name === "hub.config.json");
    if (!hubFile) {
      setError("Include hub.config.json with the track files.");
      return;
    }

    const tracks: TrackModel[] = [];
    const idxFiles = fileList.filter(
      f => f.name.endsWith(".tbi") || f.name.endsWith(".bai")
    );
    const idxHash: Record<string, File> = {};
    const fileHash: Record<string, File> = {};

    idxFiles.forEach((item) => {
      idxHash[item.name] = item;
    });

    for (const file of fileList) {
      const fileName = file.name;
      if (
        fileName.startsWith(".") ||
        fileName.endsWith(".tbi") ||
        fileName.endsWith(".bai") ||
        fileName === "hub.config.json"
      ) {
        continue;
      }
      fileHash[fileName] = file;
    }

    const json = JSON5.parse(String(await readFileAsText(hubFile)));

    for (const item of json) {
      if (Object.prototype.hasOwnProperty.call(fileHash, item.filename)) {
        const trackType = item.type.toLowerCase();
        const indexSuffix = trackType === "bam" ? ".bai" : ".tbi";
        const files = ONE_TRACK_FILE_LIST.includes(trackType)
          ? null
          : [fileHash[item.filename], idxHash[item.filename + indexSuffix]];
        const track = new TrackModel({
          type: trackType,
          fileObj: fileHash[item.filename],
          name: item.name || item.filename,
          label: item.label || item.name || item.filename,
          files: files || undefined,
          options: item.options || {},
          metadata: item.metadata || {},
        });
        tracks.push(track);
      } else {
        console.warn(
          `Skipping ${item.filename} not found in 'hub.config.json'`
        );
      }
    }

    if (tracks.length > 0) {
      dispatch(updateCurrentSession({ tracks: [...session!.tracks, ...tracks] }));
      setAdded(tracks.length);
    } else {
      setError("No tracks matched the file names in hub.config.json.");
    }
  };

  const loadHub = (files: File[]) => {
    handleFileChange(files).catch(() => setError("Could not read the hub. Check hub.config.json and try again."));
  };

  return (
    <div className="eg-import">
      <p className="eg-import-hint">
        Include <strong>hub.config.json</strong>, track files and any indexes. Tracks open as soon as you select the files.
      </p>
      <TrackFileInput
        label="Choose folder"
        hint="Open the folder containing your hub."
        mode="folder"
        onFilesChange={loadHub}
      />
      <TrackFileInput
        label="Choose multiple files"
        hint="Select the files together or drop them here."
        onFilesChange={loadHub}
      />
      {error && <p role="alert" className="eg-import-error">{error}</p>}
      {added > 0 && <p role="status">{added} {added === 1 ? "track" : "tracks"} added.</p>}
    </div>
  );
}

// MARK: - Constants

// Offer only the types the track library can display (see
// SUPPORTED_TRACK_TYPES in eg-tracks). Types listed here ahead of their
// support appear in the picker once they are added to that list.
function supportedOnly(groups: { [group: string]: string[] }) {
  const result: { [group: string]: string[] } = {};
  for (const [group, types] of Object.entries(groups)) {
    const supported = types.filter(type => isSupportedTrackType(type) && !needsFullBrowser(type));
    if (supported.length > 0) {
      result[group] = supported;
    }
  }
  return result;
}

export const TRACK_TYPES = supportedOnly({
  Numerical: ["bigWig", "bedGraph", "qBED"],
  Variant: ["vcf"],
  "Dynamic sequence": ["dynseq"],
  Annotation: ["bed", "bigBed", "bigGenePred", "refBed", "bedcolor", "hammock"],
  Peak: ["rgbpeak"],
  Categorical: ["categorical"],
  "Genome graph": ["brgfa", "graph"],
  Methylation: ["methylC", "modbed", "ballc"],
  Interaction: ["hic", "cool", "bigInteract", "longrange", "longrangecolor"],
  Stats: ["boxplot"],
  Repeats: ["rmskv2", "repeatmasker"],
  Alignment: ["bam", "pairwise", "snv", "snv2", "bigchain", "genomealign"],
  "3D Structure": ["g3d"],
  Dynamic: ["dbedgraph"],
  Image: ["omero4dn", "omeroidr"],
});

export const TYPES_DESC = {
  bigWig: "numerical data",
  bedGraph: "numerical data, processed by tabix in .gz format",
  methylC: "methylation data, processed by tabix in .gz format",
  ballc: "methylation data in ballc format",
  categorical: "categorical data, processed by tabix in .gz format",
  bed: "annotation data, processed by tabix in .gz format",
  bedcolor: "annotation data with color, processed by tabix in .gz format",
  hammock:
    "annotation data with scores (legacy hammock format), processed by tabix in .gz format",
  bigBed: "annotation data",
  bigGenePred: "gene models in a BigBed file (.bb)",
  repeatmasker: "repeats annotation data in bigBed format",
  refBed: "gene annotation data, processed by tabix in .gz format",
  hic: "long range interaction data in hic format",
  longrange: "long range interaction data in longrange format",
  longrangecolor:
    "interaction pairs with a name and color per link",
  bigInteract: "long range interaction data in bigInteract format",
  cool: "long range interaction data in cool format, use data uuid instead of URL",
  bam: "reads alignment data",
  pairwise: "alignment segments with type and value (same as snv)",
  snv: "alignment segments with type and value (same as pairwise)",
  snv2: "segment categories with optional detail columns",
  qBED: "quantized numerical data, processed by tabix in .gz format",
  g3d: "3D structure in .g3d format",
  dbedgraph: "Dynamic bedgraph data",
  omero4dn: "4DN microscopy regions and image links",
  omeroidr: "image data from IDR (Image Data Resource)",
  dynseq: "dynamic sequence",
  rgbpeak: "bigBed peaks colored by itemRgb and scaled by score",
  vcf: "Variant Call Format",
  boxplot: "show numerical data as boxplots",
  rmskv2: "RepeatMasker V2 structure with color",
  bigchain: "bigChain pairwise alignment",
  genomealign: "genome pairwise alignment",
  brgfa: "local genome graph in bed like rGFA format",
  graph: "global genome graph in bed like rGFA format",
  modbed: "read modification for methylation etc.",
};
