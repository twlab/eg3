import { useMemo, useRef, useState } from "react";
import Button from "@/components/ui/button/Button";
import { TrackFileInput } from "@/components/ui/input/FileInput";
import { columns, parseText, readTextTable, sheetTracks, suggestColumns } from "@/lib/hubBuilder/sheet";
import { templates } from "@/lib/hubBuilder/templates";
import type { HubRow } from "@/lib/hubBuilder/hub";
import type { readWorkbook } from "@/lib/hubBuilder/xlsx";

type Workbook = Awaited<ReturnType<typeof readWorkbook>>;

export default function HubSheet({ genome, add }: { genome: string; add: (tracks: HubRow[]) => void }) {
  const [paste, setPaste] = useState("");
  const [book, setBook] = useState<Workbook>();
  const [index, setIndex] = useState(0);
  const [table, setTable] = useState<string[][]>();
  const [mapping, setMapping] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const result = useMemo(() => table && sheetTracks(table, mapping, genome), [table, mapping, genome]);

  async function preview(input: File | string | Workbook, sheet = 0) {
    const token = ++request.current;
    setError("");
    setTable(undefined);
    setBusy(true);
    setIndex(sheet);
    try {
      let rows: string[][];
      if (typeof input === "string") rows = parseText(input);
      else {
        if (input instanceof File) {
          if (input.size > 8 * 1024 * 1024) throw new Error("Choose a spreadsheet up to 8 MiB.");
          if (/\.xlsx$/i.test(input.name)) {
            const { readWorkbook } = await import("@/lib/hubBuilder/xlsx");
            const workbook = await readWorkbook(input);
            if (token !== request.current) return;
            setBook(workbook);
            rows = await workbook.read(sheet);
          } else if (/\.(csv|tsv|txt)$/i.test(input.name)) {
            const delimiter = /\.csv$/i.test(input.name) ? "," : /\.tsv$/i.test(input.name) ? "\t" : undefined;
            rows = await readTextTable(input, delimiter);
          } else throw new Error("Save the sheet as .xlsx, .csv or .tsv first.");
        } else {
          rows = await input.read(sheet);
        }
      }
      if (token !== request.current) return;
      if (rows.length < 2) throw new Error("Include a header row and at least one track.");
      setMapping(suggestColumns(rows[0]));
      setTable(rows);
    } catch (e) {
      if (token === request.current) setError(e instanceof Error ? e.message : "Could not read this table.");
    } finally {
      if (token === request.current) setBusy(false);
    }
  }

  return <>
    {!table && !book && !busy && <>
      <TrackFileInput mode="file" label="Choose a spreadsheet or drop it here"
        hint="CSV, TSV or Excel (.xlsx) · Up to 5,000 tracks · Read on this device"
        onFilesChange={([file]) => void preview(file)} />
      <label className="eg-import-field">
        <span>Or paste a table with headers</span>
        <textarea rows={3} placeholder={"url, type, name\nhttps://example.org/signal.bw, bigWig, Signal"}
          value={paste} onChange={e => setPaste(e.target.value)} />
      </label>
      <div className="eg-hub-line">
        <span className="eg-import-hint eg-hub-line">hg38 examples
          {Object.entries(templates).map(([ext, href]) => <a key={ext} className="eg-import-link"
            href={href} download={"eg3-hub." + ext}>
            {ext.toUpperCase()}</a>)}
        </span>
        <Button backgroundColor="tint" disabled={!paste.trim()} onClick={() => void preview(paste)}>Preview columns</Button>
      </div>
    </>}
    {book && book.names.length > 1 && (
      <label className="eg-import-field"><span>Worksheet</span>
        <select value={index} onChange={e => void preview(book, Number(e.target.value))}>
          {book.names.map((name, i) => <option key={i} value={i}>{name}</option>)}
        </select>
      </label>
    )}
    {busy && <span role="status">Reading spreadsheet…</span>}
    {error && <p role="alert" className="eg-import-error">{error}</p>}
    {table && result && <>
      <p><strong>{table.length - 1} {table.length === 2 ? "track" : "tracks"}</strong> · Match columns to fields. Only mapped columns are used.</p>
      <div className="eg-hub-columns">
        <div><strong>Column</strong><strong>First value</strong><strong>Hub field</strong></div>
        {table[0].map((heading, i) => (
          <div key={i}>
            <span title={heading}>{heading || "Column " + (i + 1)}</span>
            <span title={table[1][i]}>{table[1][i] || "—"}</span>
            <select aria-label={"Map " + (heading || "column " + (i + 1))} value={mapping[i]}
              onChange={e => setMapping(mapping.map((field, j) => i === j ? e.target.value : field))}>
              {Object.entries(columns).map(([field, title]) => <option key={field} value={field}>{title}</option>)}
            </select>
          </div>
        ))}
      </div>
      {!!result.errors.length && <div role="alert" className="eg-import-error">
        {result.errors.slice(0, 3).map((issue, i) => <p key={i}>{issue}</p>)}
        {result.errors.length > 3 && <p>And {result.errors.length - 3} more.</p>}
      </div>}
    </>}
    {(table || book || busy) && <div className="eg-hub-line">
      <button type="button" className="eg-import-link" onClick={() => {
        ++request.current;
        setBusy(false);
        setTable(undefined);
        setBook(undefined);
        setError("");
      }}>{busy ? "Cancel" : "Change table"}</button>
      {result && <Button backgroundColor="tint" disabled={!!result.errors.length || !result.tracks.length}
        onClick={() => add(result.tracks)}>Add to hub</Button>}
    </div>}
  </>;
}
