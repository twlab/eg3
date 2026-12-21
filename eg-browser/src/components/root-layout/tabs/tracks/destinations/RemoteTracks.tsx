import { needsFullBrowser } from "wuepgg3-track/src/lib/browserFeatures";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigation, type NavigationComponentProps } from "@/components/core-navigation/NavigationStack";
import { openBrowserHub } from "@/lib/ucscConnection";

// UI Components
import Button from "@/components/ui/button/Button";
import TabView from "@/components/ui/tab-view/TabView";
import FacetTable from "./FacetTable";
import { remoteTrackSearch } from "./remoteTrackSearch";
import { TrackFileInput } from "@/components/ui/input/FileInput";
import "./TrackImport.css";
import { generateUUID, isSupportedTrackType } from "wuepgg3-track";
// Redux Imports
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import {
  addTracks,
  selectCurrentSession,
  updateCurrentSession,
} from "@/lib/redux/slices/browserSlice";
import {
  connectUcscHub,
  addCustomTracksPool,
  selectCustomTracksPool,
} from "@/lib/redux/slices/hubSlice";

// Custom Hooks

// External Libraries
import JSON5 from "json5";

// wuepgg3-track Imports
import {
  ITrackModel,
  DataHubParser,
  HELP_LINKS,
  readFileAsText,
} from "wuepgg3-track";
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";
import useMidSizeNavigationTab from "@/lib/hooks/useMidSizeNavigationTab";
export default function RemoteTracks({ params }: NavigationComponentProps) {
  useMidSizeNavigationTab();
  return (
    <TabView
      initialTab={params?.hub ? "add-data-hubs" : "add-tracks"}
      tabs={[
        {
          label: "Add Tracks",
          value: "add-tracks",
          component: <AddTracks />,
        },
        {
          label: "Add Data Hubs",
          value: "add-data-hubs",
          component: <AddDataHubs expanded={params?.hub} />,
        },
      ]}
    />
  );
}

// MARK: - Add Tracks

interface TrackState {
  type: string;
  url: string;
  name: string;
  metadata: {
    genome: string;
  };
  indexUrl?: string;
  searchIndex?: string | null;
  searchTrix?: string;
  searchTrixIndex?: string;
  queryGenome?: string;
  options?: Record<string, any>;
  optionsText?: string;
}

function AddTracks() {
  const currentSession = useAppSelector(selectCurrentSession);
  const customTracksPool = useAppSelector(selectCustomTracksPool);
  const [submitted, setSubmitted] = React.useState(false);
  const [submitAttempted, setSubmitAttempted] = React.useState(false);
  const _genomeConfig = useCurrentGenome();
  const dispatch = useAppDispatch();

  const typeSectionRef = React.useRef<HTMLLabelElement>(null);
  const urlSectionRef = React.useRef<HTMLDivElement>(null);
  const genomeSectionRef = React.useRef<HTMLLabelElement>(null);

  const [trackState, setTrackState] = React.useState<TrackState>({
    type: TRACK_TYPES.Numerical[0],
    url: "",
    name: "",
    metadata: { genome: currentSession?.genomeId ?? "" },
    queryGenome: "",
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

  const needsIndex = TYPES_NEED_INDEX.includes(trackState.type.toLowerCase());
  const typeComplete = !!trackState.type;
  const urlComplete = !!trackState.url.trim();
  const genomeComplete = !!trackState.metadata.genome;
  const searchIndexId = React.useId();
  const { refBed: search, trix, options, valid } = remoteTrackSearch(trackState);
  const canSubmit = typeComplete && urlComplete && genomeComplete && valid;

  const handleTypeChange = (type: string) => {
    setTrackState(prev => ({
      ...prev, type, indexUrl: undefined, searchIndex: undefined,
      searchTrix: undefined, searchTrixIndex: undefined,
    }));
    setSubmitted(false);
  };

  const handleUrlChange = (url: string) => {
    setTrackState((prev) => ({ ...prev, url }));
    setSubmitted(false);
  };

  const handleIndexUrlChange = (indexUrl: string) => {
    setTrackState((prev) => ({ ...prev, indexUrl }));
  };

  const handleQueryGenomeChange = (queryGenome: string) => {
    setTrackState((prev) => ({ ...prev, queryGenome }));
  };

  const handleTrackGenomeChange = (genome: string) => {
    setTrackState((prev) => ({
      ...prev,
      queryGenome: genome,
      metadata: { ...prev.metadata, genome },
    }));
  };

  const handleOptionsChange = (value: string) => {
    try {
      const options = JSON5.parse(value) as Record<string, any>;
      setTrackState((prev) => ({ ...prev, options, optionsText: value }));
    } catch {
      setTrackState((prev) => ({ ...prev, options: undefined, optionsText: value }));
    }
  };

  const handleSubmit = () => {
    setSubmitAttempted(true);
    if (!canSubmit) {
      if (!typeComplete) {
        typeSectionRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      } else if (!urlComplete || !valid) {
        urlSectionRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      } else if (!genomeComplete) {
        genomeSectionRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }
      return;
    }
    if (currentSession) {
      const rawUrl = trackState.url.trim();
      const finalUrl =
        rawUrl && !/^https?:\/\/|^ftp:\/\//i.test(rawUrl)
          ? `https://${rawUrl}`
          : rawUrl;
      const track: ITrackModel = {
        type: trix ? "biggenepred" : trackState.type,
        url: finalUrl,
        name: trackState.name || (trix ? "bigGenePred" : ""),
        options,
        metadata: { genome: trackState.metadata.genome },
        id: generateUUID(),
        isSelected: false,
      };
      if (needsIndex && trackState.indexUrl) {
        track.indexUrl = trackState.indexUrl;
      }
      if (track.type === "genomealign" || track.type === "bigchain") {
        track.querygenome = trackState.queryGenome || currentSession.genomeId;
      }

      dispatch(addCustomTracksPool([...customTracksPool, track]));
      dispatch(addTracks(track));
      setSubmitted(true);
    }
  };

  const handleAddNew = () => {
    setTrackState({
      type: TRACK_TYPES.Numerical[0],
      url: "",
      name: "",
      metadata: { genome: currentSession?.genomeId ?? "" },
      queryGenome: "",
    });
    setSubmitted(false);
    setSubmitAttempted(false);
  };

  return (
    <>
      <AvailableTracks />
      <div className="eg-import">
        <label ref={typeSectionRef} className="eg-import-field">
          <span>Track type</span>
          <SelectTrackType
            selectedType={trackState.type}
            onTypeChange={handleTypeChange}
            hasError={submitAttempted && !typeComplete}
          />
        </label>

        <div ref={urlSectionRef} className="eg-import-group">
          <TrackFileUrl
            trackType={trackState.type}
            url={trackState.url}
            indexUrl={trackState.indexUrl}
            urlError={trix?.fileError || (submitAttempted && !urlComplete ? "Enter a file URL." : "")}
            isBigGenePred={!!trix}
            showIndex={needsIndex}
            isRefBed={!!search}
            showQueryGenome={
              trackState.type === "genomealign" ||
              trackState.type === "bigchain"
            }
            queryGenome={trackState.queryGenome}
            onUrlChange={handleUrlChange}
            onIndexUrlChange={handleIndexUrlChange}
            onQueryGenomeChange={handleQueryGenomeChange}
          />
          {trix && (
            <div className="eg-import-field">
              <label htmlFor={searchIndexId}>Trix gene search URL (.ix, optional)</label>
              <input
                id={searchIndexId}
                type="url"
                placeholder="https://example.com/genes.ix"
                value={trix.value}
                onChange={e => {
                  const searchTrix = e.currentTarget.value;
                  setTrackState(prev => ({ ...prev, searchTrix, searchTrixIndex: undefined }));
                }}
                aria-invalid={!!trix.error}
                aria-describedby={searchIndexId + "-hint"}
              />
              <span id={searchIndexId + "-hint"} className={trix.error ? "eg-import-error" : "eg-import-hint"}>
                {trix.error || "Search requires matching Trix files and a name index inside the .bb file."}
              </span>
              {(trix.value.trim() || trix.indexValue || trix.indexError) && (
                <>
                  <label className="mt-1" htmlFor={searchIndexId + "-ixx"}>
                    Trix index URL (.ixx{trix.suggested ? ", optional" : ""})
                  </label>
                  <input
                    id={searchIndexId + "-ixx"}
                    type="url"
                    placeholder={trix.suggested || "https://example.com/genes.ixx"}
                    value={trix.indexValue}
                    onChange={e => {
                      const searchTrixIndex = e.currentTarget.value;
                      setTrackState(prev => ({ ...prev, searchTrixIndex }));
                    }}
                    aria-invalid={!!trix.indexError}
                    aria-required={!!trix.value && !trix.suggested}
                    aria-describedby={searchIndexId + "-ixx-hint"}
                  />
                  <span id={searchIndexId + "-ixx-hint"} className={trix.indexError ? "eg-import-error" : "eg-import-hint"}>
                    {trix.indexError || (trix.suggested
                      ? "Leave blank to use the matching .ixx file in the same folder."
                      : "Use the URL of the matching .ixx file.")}
                  </span>
                </>
              )}
            </div>
          )}
          {search && (
            <div className="eg-import-field">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <label htmlFor={searchIndexId}>Gene search index URL (optional)</label>
                <button
                  type="button"
                  disabled={!search.suggested}
                  title="Append .names.tsv.gz to the file path without query parameters or fragments"
                  onClick={() => setTrackState(prev => ({ ...prev, searchIndex: null }))}
                  className="eg-import-link"
                >
                  Use default
                </button>
              </div>
              <input
                id={searchIndexId}
                type="url"
                placeholder="https://example.com/genes.refbed.gz.names.tsv.gz"
                value={search.value}
                onChange={e => {
                  const searchIndex = e.currentTarget.value;
                  setTrackState(prev => ({ ...prev, searchIndex }));
                }}
                aria-invalid={!search.valid}
                aria-describedby={searchIndexId + "-hint"}
              />
              <span id={searchIndexId + "-hint"} className={search.valid ? "eg-import-hint" : "eg-import-error"}>
                {!search.valid ? "Enter an HTTP or HTTPS URL."
                  : trackState.searchIndex === null && search.value && /[?#]/.test(trackState.url)
                    ? "The default omits query parameters and fragments. Paste a signed index URL if required."
                    : "Leave blank to disable gene search."}
              </span>
            </div>
          )}
        </div>

        <div className="eg-import-row">
          <label ref={genomeSectionRef} className="eg-import-field">
            <span>Assembly</span>
            {genomesInSession.length > 0 ? (
              <select
                value={trackState.metadata.genome || genomesInSession[0]}
                onChange={e => handleTrackGenomeChange(e.target.value)}
                aria-required="true"
                aria-invalid={submitAttempted && !genomeComplete}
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
            <span>Track label <span className="eg-import-hint">(optional)</span></span>
            <input
              type="text"
              placeholder="My track"
              value={trackState.name}
              onChange={e => {
                const name = e.currentTarget.value;
                setTrackState(prev => ({ ...prev, name }));
              }}
            />
          </label>
        </div>

        <label className="eg-import-field">
          <span>Options <span className="eg-import-hint">(optional JSON)</span></span>
          <textarea
            value={trackState.optionsText ?? ""}
            rows={2}
            placeholder='{ "color": "blue", "height": 20 }'
            onChange={e => handleOptionsChange(e.target.value)}
          />
        </label>

        <div className="eg-import-actions">
          {!submitted ? (
            <Button onClick={handleSubmit}>Add Track</Button>
          ) : (
            <>
              <span role="status">Track added</span>
              <Button onClick={handleSubmit} disabled={!canSubmit} outlined>Add Same</Button>
              <Button onClick={handleAddNew}>Add New</Button>
            </>
          )}
        </div>
      </div>
    </>
  );
}

interface SelectTrackTypeProps {
  selectedType: string;
  onTypeChange: (type: string) => void;
  hasError?: boolean;
}

function SelectTrackType({
  selectedType,
  onTypeChange,
  hasError,
}: SelectTrackTypeProps) {
  return (
    <select
      aria-required="true"
      aria-invalid={hasError}
      value={selectedType}
      onChange={(e) => onTypeChange(e.target.value)}
    >
      {Object.entries(TRACK_TYPES).map(([group, types]) => (
        <optgroup label={group} key={group}>
          {types.map((type) => (
            <option key={type} value={type}>
              {type} — {TYPES_DESC[type as keyof typeof TYPES_DESC]}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

interface TrackFileUrlProps {
  trackType: string;
  url: string;
  indexUrl?: string;
  urlError: string;
  showIndex: boolean;
  isRefBed: boolean;
  isBigGenePred: boolean;
  showQueryGenome?: boolean;
  queryGenome?: string;
  onUrlChange: (url: string) => void;
  onIndexUrlChange: (indexUrl: string) => void;
  onQueryGenomeChange?: (queryGenome: string) => void;
}

function TrackFileUrl({
  trackType,
  url,
  indexUrl,
  urlError,
  showIndex,
  isRefBed,
  isBigGenePred,
  showQueryGenome,
  queryGenome,
  onUrlChange,
  onIndexUrlChange,
  onQueryGenomeChange,
}: TrackFileUrlProps) {
  const id = React.useId();
  const indexedExample = ["pairwise", "snv", "snv2", "omero4dn"].includes(trackType)
    ? "https://example.com/" + trackType + ".bed.gz" : "";
  return (
    <>
      <div className="eg-import-field">
        <label htmlFor={id}>File URL</label>
        <input
          type="text"
          id={id}
          aria-invalid={!!urlError}
          placeholder={isBigGenePred ? "https://example.com/genes.bb"
            : isRefBed ? "https://example.com/genes.refbed.gz" : indexedExample || "https://example.com/track.bigWig"}
          aria-required="true"
          value={url}
          onChange={(e) => onUrlChange(e.target.value)}
        />
        {urlError && <p className="eg-import-error" role="alert">{urlError}</p>}
      </div>
      {showIndex && (
        <div className="eg-import-field">
          <label htmlFor={id + "-index"}>
            Index URL{" "}
            <span className="opacity-70">
              {isRefBed
                ? /[?#]/.test(url)
                  ? "— enter the separate .tbi or .csi URL for signed or parameterized files"
                  : "— optional for .tbi beside the file, required for .csi"
                : "— only if not co-located with data file"}
            </span>
          </label>
          <input
            type="text"
            id={id + "-index"}
            aria-label="Index URL"
            placeholder={isRefBed ? "https://example.com/genes.refbed.gz.tbi"
              : indexedExample ? indexedExample + ".tbi" : "https://example.com/index"}
            value={indexUrl ?? ""}
            onChange={(e) => onIndexUrlChange(e.target.value)}
          />
        </div>
      )}
      {showQueryGenome && (
        <div className="eg-import-field">
          <label htmlFor={id + "-query"}>Query genome</label>
          <input
            type="text"
            id={id + "-query"}
            value={queryGenome || ""}
            onChange={(e) => onQueryGenomeChange?.(e.target.value)}
          />
        </div>
      )}
    </>
  );
}

function AvailableTracks() {
  const currentSession = useAppSelector(selectCurrentSession);
  const customTracksPool = useAppSelector(selectCustomTracksPool);
  const dispatch = useAppDispatch();
  const addedTrackUrls = useMemo(
    () => new Set(currentSession?.tracks.map(track => track.url || track.name)),
    [currentSession?.tracks],
  );
  if (!currentSession || !customTracksPool.length) return null;
  return (
    <section className="eg-import-available">
      <h3>Available tracks</h3>
      <FacetTable
        tracks={customTracksPool}
        addedTracks={currentSession.tracks}
        onTracksAdded={tracks =>
          dispatch(updateCurrentSession({ tracks: [...currentSession.tracks, ...tracks] }))
        }
        publicTrackSets={undefined}
        addedTrackSets={addedTrackUrls}
        addTermToMetaSets={() => {}}
        contentColorSetup={{ color: "var(--panel-text)", background: "var(--panel-bg)" }}
      />
    </section>
  );
}

// MARK: - Add Data Hubs

function AddDataHubs({ expanded }: { expanded?: string }) {
  const dispatch = useAppDispatch();
  const urlId = React.useId();
  const { push } = useNavigation();
  const currentSession = useAppSelector(selectCurrentSession);
  const [inputUrl, setInputUrl] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const customTracksPool = useAppSelector(selectCustomTracksPool);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    setIsLoading(false);
    setError("");
    return () => request.current?.abort();
  }, [currentSession?.id, currentSession?.genomeId]);

  const loadHub = async () => {
    if (!inputUrl.trim() || !currentSession || isLoading) return;
    const controller = new AbortController();
    request.current = controller;
    setIsLoading(true);
    setError("");
    try {
      const { ucsc, washu } = await openBrowserHub(inputUrl, currentSession.genomeId, controller.signal);
      if (controller.signal.aborted) return;
      if (ucsc) {
        dispatch(connectUcscHub(ucsc));
        push({ path: "choose-tracks", params: { id: ucsc.id, expanded: expanded || "" } });
      } else {
        const tracks = new DataHubParser().getTracksInHub(washu, "Custom hub");
        const defaults = tracks.filter(track => track.showOnHubLoad);
        if (defaults.length) dispatch(addTracks(defaults));
        dispatch(addCustomTracksPool([...customTracksPool, ...tracks]));
      }
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Could not load this hub.");
    } finally {
      if (!controller.signal.aborted) setIsLoading(false);
    }
  };

  const handleFileUpload = async ([file]: File[]) => {
    setError("");
    try {
      const json = JSON5.parse(String(await readFileAsText(file)));
      const parser = new DataHubParser();

      const tracks = parser.getTracksInHub(json, "Custom hub");

      const tracksToShow = tracks.filter((track) => track.showOnHubLoad);
      if (tracksToShow.length > 0) {
        dispatch(
          updateCurrentSession({
            tracks: [...currentSession!.tracks, ...tracksToShow],
          }),
        );
      }
      dispatch(addCustomTracksPool([...customTracksPool, ...tracks]));
    } catch {
      setError("Could not load the hub file. Check the WashU JSON format.");
    }
  };

  return (
    <>
      <AvailableTracks />
      <div className="eg-import">
        <div className="eg-import-field">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor={urlId}>Remote Hub URL</label>
            <a
              href={HELP_LINKS.datahub}
              target="_blank"
              rel="noopener noreferrer"
              className="eg-import-link"
            >
              Documentation
            </a>
          </div>
          <div className="eg-import-address">
            <input
              id={urlId}
              placeholder="https://example.org/hub.txt"
              disabled={isLoading}
              onKeyDown={event => { if (event.key === "Enter") void loadHub(); }}
              type="text"
              value={inputUrl}
              onChange={e => setInputUrl(e.target.value)}
            />
            <Button disabled={!inputUrl.trim() || isLoading} onClick={loadHub}>
              {isLoading ? "Loading…" : "Load Hub"}
            </Button>
          </div>
          <p className="eg-import-hint">
            Supports WashU JSON and <strong>UCSC track hubs</strong> (hub.txt, genomes.txt or trackDb.txt).
            A standalone trackDb uses {currentSession?.genomeId}.
          </p>
        </div>
        <div className="eg-import-field">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3>Upload Hub File</h3>
            <button type="button" className="eg-import-link" onClick={() => push({ path: "build-data-hub" })}>
              Build a data hub
            </button>
          </div>
          <TrackFileInput
            label="Choose a JSON file or drop it here"
            hint="Use full track URLs in the WashU hub file."
            mode="file"
            accept=".json"
            onFilesChange={handleFileUpload}
          />
        </div>
        {error && <p role="alert" className="eg-import-error">{error}</p>}
      </div>
    </>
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
  Annotation: ["bed", "bigBed", "refBed", "bigGenePred", "bedcolor", "hammock"],
  Peak: ["rgbpeak"],
  Categorical: ["categorical"],
  // "Transcription Factor": ["jaspar"],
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

export const NUMERRICAL_TRACK_TYPES = ["bigwig", "bedgraph"]; // the front UI we allow any case of types, in TrackModel only lower case

export const TYPES_NEED_INDEX = [
  "bedgraph",
  "methylc",
  "categorical",
  "bed",
  "refbed",
  "longrange",
  "longrangecolor",
  "bam",
  "pairwise",
  "snv",
  "snv2",
  "omero4dn",
  "qbed",
  "dbedgraph",
  "vcf",
  "genomealign",
  "bedcolor",
  "hammock",
  "brgfa",
  "graph",
  "modbed",
  "ballc",
];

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
  bigGenePred: "gene annotations in bigBed format (.bb)",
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
  // jaspar: "transcription factor binding data from Jaspar",
  modbed: "read modification for methylation etc.",
};

//  // Create a map to store files without suffix as keys and corresponding file objects as values
//       const fileMap = new Map();

//       fileList.forEach((file) => {
//         const nameWithoutSuffix = file.name.replace(indexSuffix, "");

//         if (!fileMap.has(nameWithoutSuffix)) {
//           // Initialize an array for this name without suffix
//           fileMap.set(nameWithoutSuffix, []);
//         }

//         // Add the current file object to the array
//         fileMap.get(nameWithoutSuffix).push(file);
//       });

//       // Filter the map to keep only entries with more than one file object
//       const matchingFiles = Array.from(fileMap.values()).filter(
//         (fileArray) => fileArray.length > 1
//       );

//       if (matchingFiles.length === 0) {
//         setTrackState((prev) => ({
//           ...prev,
//           msg: "Please select both track and index files",
//         }));
//         return null;
//       }

//       // Flatten the array of arrays into a single array of matching file objects
//       const matchingFilesArray = matchingFiles.flat();
//       const result = matchingFilesArray.filter(
//         (file) => !file.name.endsWith(".tbi")
//       );

//       console.log(result);
//       console.log(matchingFilesArray);
//       // matchingFiles.map(([name]) => {
//       //   tracks.push(
//       //     new TrackModel({
//       //       type: trackState.type,
//       //       url: "",
//       //       fileObj: fileList[0],
//       //       name: fileList[0].name,
//       //       label: fileList[0].name,
//       //       files: fileList,
//       //       id: generateUUID(),
//       //       options: trackState.options ? trackState.options : {},
//       //     })
//       //   );
//       // });
