import { TrackFileInput } from "@/components/ui/input/FileInput";
import "./TrackImport.css";
import Button from "@/components/ui/button/Button";
import React from "react";
import JSON5 from "json5";
import { generateUUID, isSupportedTrackType } from "wuepgg3-track";
import { ITrackModel, HELP_LINKS } from "wuepgg3-track";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import {
  selectCurrentSession,
  updateCurrentSession,
} from "@/lib/redux/slices/browserSlice";
import useExpandedNavigationTab from "@/lib/hooks/useExpandedNavigationTab";

interface TextTrackState {
  textType: string;
  msg: string;
  isFileHuge: boolean;
  files: File[];
  options?: Record<string, unknown>;
}

const TEXT_TYPE_DESC = {
  bed: {
    label: "bed",
    desc: "text file in BED format, each column is separated by tab",
    example: `chr1	13041	13106	reg1	1	+
chr1	753329	753698	reg2	2	+
chr1	753809	753866	reg3	3	+
chr1	754018	754252	reg4	4	+
chr1	754361	754414	reg5	5	+
chr1	754431	754492	reg6	6	+
chr1	755462	755550	reg7	7	+
chr1	761040	761094	reg8	8	+
chr1	787470	787560	reg9	9	+
chr1	791123	791197	reg10	10	+`,
  },
  bedGraph: {
    label: "bedGraph",
    desc: "text file in bedGraph format, 4 columns bed file, each column is chromosome, start, end and value",
    example: `chr6	52155366	52155379	14
chr6	52155379	52155408	13
chr6	52155408	52155426	12
chr6	52155426	52155433	11
chr6	52155433	52155442	10
chr6	52155442	52155446	9
chr6	52155446	52155472	8
chr6	52155472	52155475	9
chr6	52155475	52155499	8
chr6	52155499	52155501	7`,
  },
  refBed: {
    label: "refBed gene annotation",
    desc: "gene annotation track in refBed format",
    example: `chr1	11868	14409	11868	11868	+	DDX11L1	ENST00000456328.2	pseudo	11868,12612,13220,	12227,12721,14409,	Homo sapiens DEAD/H (Asp-Glu-Ala-Asp/His) box helicase 11 like 1 (DDX11L1), non-coding RNA.
chr1	29553	31097	29553	29553	+	MIR1302-11	ENST00000473358.1	nonCoding	29553,30563,30975,	30039,30667,31097,	
chr1	30266	31109	30266	30266	+	MIR1302-11	ENST00000469289.1	nonCoding	30266,30975,	30667,31109,`,
  },
  longrange: {
    label: "long-range text",
    desc: "the long-range interaction in text format",
    example: `chr1    713605  715737  chr1:720589-722848,2
chr1    717172  720090  chr1:761197-762811,2
chr1    720589  722848  chr1:713605-715737,2
chr1    755977  758438  chr1:758539-760203,2`,
  },
  "longrange-AndreaGillespie": {
    label: "long-range format by CHiCANE",
    desc: "a long-range interaction format by CHiCANE",
    example: `"id"	"trans"	"b2b"	"distance"	"count"	"score"
"chr20:49368733-49369493<->chr20:50528173-50533850"	FALSE	FALSE	1161898.5	309	79.7857303792859
"chr5:1287807-1300847<->CMV:157565-178165"	TRUE	FALSE	NA	51	62.8795109965162`,
  },
  longrangecolor: {
    label: "long-range text with name and color",
    desc: "the long-range interaction in text format with feature name and color",
    example: `chr1        36612957        36628346        chr1:36746973-36748711,10.92        FeatureA        #A7226E  
chr1        36746973        36748711        chr1:36612957-36628346,10.92        FeatureA        #A7226E  
chr1        36612957        36628346        chr1:36748712-36749060,7.1        FeatureA        #A7226E`,
  },
  qbed: {
    label: "qBED",
    desc: "Text file in qBED format, comprising 4-6 columns: chrom, start, end, value; and, optionally, strand and annotation",
    example: `chr1    51441754        51441758        1       -       CTAGAGACTGGC
chr1    51441754        51441758        21      -       CTTTCCTCCCCA
chr1    51982564        51982568        3       +       CGCGATCGCGAC`,
  },
  bedcolor: {
    label: "bed regions with colors",
    desc: "standard bed 3 column format + 4th column as color string, hex or rgb or color name",
    example: `chr7	128535000	128855000	#0a4be5
chr7	128855000	128960000	#26080f
chr7	128855000	129140000	#b9abed`,
  },
};

export default function LocalTextTracks() {
  useExpandedNavigationTab();

  const session = useAppSelector(selectCurrentSession);
  const dispatch = useAppDispatch();

  const [trackState, setTrackState] = React.useState<TextTrackState>({
    textType: "bed",
    msg: "",
    isFileHuge: false,
    files: [],
  });

  const handleTypeChange = (textType: string) => {
    setTrackState((prev) => ({ ...prev, textType, msg: "" }));
  };

  const handleOptionsChange = (value: string) => {
    try {
      const options = JSON5.parse(value);
      setTrackState((prev) => ({ ...prev, options }));
    } catch (error) {
      setTrackState((prev) => ({ ...prev, options: undefined }));
    }
  };

  const handleFileChange = (files: File[]) => {
    setTrackState((prev) => ({ ...prev, files, msg: "" }));
  };

  const handleHugeFileToggle = () => {
    setTrackState((prev) => ({ ...prev, isFileHuge: !prev.isFileHuge }));
  };

  const handleSubmit = () => {
    if (!trackState.files.length) {
      setTrackState((prev) => ({ ...prev, msg: "Please select files." }));
      return;
    }

    const { textType, isFileHuge, options } = trackState;
    const typedArray = textType.split("-");
    const textConfig = {
      isFileHuge,
      subType: typedArray[1],
    };

    const tracks: ITrackModel[] = trackState.files.map((file) => ({
      type: typedArray[0],
      url: "",
      fileObj: file,
      name: file.name,
      label: file.name,
      isText: true,
      files: undefined,
      textConfig,
      options: options || {},
      metadata: {},
      id: generateUUID(),
      isSelected: false,
    }));

    if (session && tracks.length > 0) {
      dispatch(
        updateCurrentSession({
          tracks: [...session.tracks, ...tracks],
        })
      );
    }

    setTrackState((prev) => ({ ...prev, msg: "Track added successfully." }));
  };

  const currentType = TEXT_TYPE_DESC[trackState.textType as keyof typeof TEXT_TYPE_DESC];
  const missingFiles = !!trackState.msg && !trackState.files.length;
  const typeId = React.useId();

  return (
    <div className="eg-import">
      <div className="eg-import-field">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor={typeId}>Track type</label>
          <a
            href={HELP_LINKS.textTrack}
            target="_blank"
            rel="noopener noreferrer"
            className="eg-import-link"
          >
            Documentation
          </a>
        </div>
        <select
          id={typeId}
          value={trackState.textType}
          onChange={e => handleTypeChange(e.target.value)}
        >
          {Object.entries(TEXT_TYPE_DESC)
            .filter(([key]) => isSupportedTrackType(key.split("-")[0]))
            .map(([key, value]) => (
              <option value={key} key={key}>{value.label}</option>
            ))}
        </select>
        <p className="eg-import-hint">{currentType.desc}</p>
        <details className="eg-import-example" open>
          <summary>Example</summary>
          <pre tabIndex={0}>{currentType.example}</pre>
        </details>
      </div>

      <div className="eg-import-field">
        <h3>Track file</h3>
        <TrackFileInput
          label="Choose text files or drop them here"
          hint="Select one or more plain-text files of the same type."
          files={trackState.files}
          invalid={missingFiles}
          onFilesChange={handleFileChange}
        />
      </div>

      <label className="eg-import-field">
        <span>Options <span className="eg-import-hint">(optional JSON)</span></span>
        <textarea
          rows={2}
          placeholder='{ "color": "blue", "height": 40 }'
          onChange={e => handleOptionsChange(e.target.value)}
        />
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={trackState.isFileHuge}
          onChange={handleHugeFileToggle}
        />
        Use a Worker thread for large files
      </label>

      <div className="eg-import-actions">
        {trackState.msg && (
          <p role={missingFiles ? "alert" : "status"} className={missingFiles ? "eg-import-error" : undefined}>
            {trackState.msg}
          </p>
        )}
        <Button onClick={handleSubmit}>Add Track</Button>
      </div>
    </div>
  );
}
