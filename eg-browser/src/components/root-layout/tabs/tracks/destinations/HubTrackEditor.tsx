import { XMarkIcon } from "@heroicons/react/24/outline";
import { alignment, type HubContext, type HubRow } from "@/lib/hubBuilder/hub";
import { remoteTrackSearch } from "./remoteTrackSearch";

type Props = {
  row: HubRow;
  context: HubContext;
  formats: string[];
  change: (patch: Partial<HubRow>) => void;
};

export default function HubTrackEditor({ row, context, formats, change }: Props) {
  const { fields = [], type } = row;
  const { localFiles, indexed } = context;
  const { refBed, trix } = remoteTrackSearch(row);
  return <div className="eg-hub-editor">
    <div className="eg-import-row">
      <label className="eg-import-field">
        <span>Track type</span>
        <select value={context.types.has(type) ? type : ""} onChange={e => {
          const type = e.target.value;
          change({
            type, display: undefined, querygenome: undefined,
            indexUrl: indexed.has(type) ? row.indexUrl : undefined,
            searchIndex: undefined, searchTrix: undefined, searchTrixIndex: undefined,
          });
        }}>
          <option value="">{type && !context.types.has(type) ? type + " (unavailable)" : "Choose type"}</option>
          {formats.map(format => <option key={format} value={format.toLowerCase()}>{format}</option>)}
        </select>
      </label>
      <label className="eg-import-field">
        <span>Track label</span>
        <input value={row.label ?? row.name} onChange={e => change(row.label === undefined
          ? { name: e.target.value } : { label: e.target.value })} />
      </label>
    </div>
    {row.label !== undefined && <label className="eg-import-field">
      <span>Track name</span>
      <input value={row.name} onChange={e => change({ name: e.target.value })} />
    </label>}
    {localFiles ? <p className="eg-import-hint">{row.url}
      {type === "refbed" && localFiles.has(row.url + ".names.tsv.gz") && " · Gene search enabled"}
    </p> : <>
      <label className="eg-import-field">
        <span>File URL</span>
        <input type="url" value={row.url} onChange={e => change({
          url: e.target.value,
          indexUrl: undefined, searchTrix: undefined, searchTrixIndex: undefined,
          searchIndex: row.searchIndex === null ? null : undefined,
        })} />
        {(row.indexUrl || row.searchIndex || row.searchTrix) &&
          <small>Changing this URL clears the linked index URLs.</small>}
      </label>
      {(indexed.has(type) || row.indexUrl) && <label className="eg-import-field">
        <span>Index URL {indexed.has(type) && <small>Optional for a matching {type === "bam" ? ".bai" : ".tbi"}</small>}</span>
        <input type="url" aria-label="Index URL" value={row.indexUrl || ""}
          onChange={e => change({ indexUrl: e.target.value })} />
      </label>}
      {refBed && <div className="eg-import-field">
        <div className="eg-hub-line">
          <strong>Gene search index URL</strong>
          <button type="button" className="eg-import-link" disabled={!refBed.suggested}
            onClick={() => change({ searchIndex: null })}>Use default</button>
        </div>
        <input aria-label="Gene search index URL" type="url" value={refBed.value}
          placeholder="Optional .names.tsv.gz" onChange={e => change({ searchIndex: e.target.value })} />
      </div>}
      {trix && <>
        <label className="eg-import-field"><span>Gene search URL (.ix)</span>
          <input type="url" value={trix.value} placeholder="Optional" onChange={e => change({
            searchTrix: e.target.value, searchTrixIndex: undefined,
          })} />
        </label>
        <label className="eg-import-field"><span>Gene search index URL (.ixx)</span>
          <input type="url" value={trix.indexValue} placeholder={trix.suggested || "Optional"}
            onChange={e => change({ searchTrixIndex: e.target.value })} />
        </label>
      </>}
      {alignment(type) && <label className="eg-import-field">
        <span>Query assembly</span>
        <input value={row.querygenome || ""} onChange={e => change({ querygenome: e.target.value })} />
      </label>}
    </>}
    <div className="eg-hub-style">
      <label>Color
        <input type="color" value={/^#[\da-f]{6}$/i.test(row.color || "") ? row.color : "#17629c"}
          onChange={e => change({ color: e.target.value })} />
      </label>
      <input aria-label="Color value" placeholder="Default" value={row.color || ""}
        onChange={e => change({ color: e.target.value })} />
      <label>Height
        <input type="number" min={1} placeholder="Auto" value={row.height || ""}
          onChange={e => change({ height: e.target.value })} />
      </label>
      <label><input type="checkbox" checked={!!row.flip} onChange={e => change({ flip: e.target.checked })} />
        Flip vertically</label>
    </div>
    <div className="eg-hub-line">
      <strong>Metadata</strong>
      <button type="button" className="eg-import-link" onClick={() => change({ fields: [...fields, ["", ""]] })}>
        + Add field
      </button>
    </div>
    {fields.map(([term, value], i) => (
      <div className="eg-hub-field" key={i}>
        <input aria-label={"Term " + (i + 1)} value={term} placeholder="Sample, Assay…"
          onChange={e => change({ fields: fields.map((item, j) => i === j ? [e.target.value, value] : item) })} />
        <input aria-label={"Value " + (i + 1)} value={value} placeholder="Value"
          onChange={e => change({ fields: fields.map((item, j) => i === j ? [term, e.target.value] : item) })} />
        <button className="eg-hub-icon" aria-label={"Remove field " + (i + 1)}
          onClick={() => change({ fields: fields.filter((_, j) => j !== i) })}><XMarkIcon width={16} /></button>
      </div>
    ))}
  </div>;
}
