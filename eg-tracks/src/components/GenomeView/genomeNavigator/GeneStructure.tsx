import { memo } from "react";
import type Gene from "../../../models/Gene";
import type { IdbRecord } from "../../../models/Gene";

interface Props {
  gene: Gene;
  start: number;
  end: number;
  detail?: boolean;
  dark?: boolean;
}

const bp = new Intl.NumberFormat("en-US");

// Coordinates stay zero-based and half-open until the detail ruler is labeled.
function GeneStructure({ gene, start, end, detail, dark }: Props) {
  const left = Math.max(start, gene.locus.start);
  const right = Math.min(end, gene.locus.end);
  if (!(left < right) || !Number.isFinite(end - start)) return null;

  const width = detail ? 440 : 235;
  const height = detail ? 58 : 22;
  const y = detail ? 40 : 11;
  const x = (base: number) =>
    2 + Math.round(((base - start) * (width - 4) * 10) / (end - start)) / 10;
  const line = dark ? "#9bbbd4" : "#477191";
  const record: IdbRecord = gene.dbRecord;
  const hasCDS = Number.isFinite(record.cdsStart) && Number.isFinite(record.cdsEnd);
  const starts = String(record.exonStarts ?? "").split(",");
  const ends = String(record.exonEnds ?? "").split(",");
  const exons = starts
    .map((value, i) => ({
      a: Math.max(left, Number.parseInt(value, 10)),
      b: Math.min(right, Number.parseInt(ends[i], 10)),
    }))
    .filter(({ a, b }) => a < b)
    .sort((one, two) => one.a - two.a);

  // One path per layer keeps the SVG small even for exon-rich transcripts.
  const segment = (a: number, b: number) =>
    a < b ? `M${x(a)} ${y}H${Math.max(x(a) + 1, x(b))}` : "";
  let thin = "";
  let coding = "";
  let arrows = "";
  let previous = left;
  const direction = gene.strand === "+" ? 1 : gene.strand === "-" ? -1 : 0;
  for (const { a, b } of exons) {
    thin += segment(a, b);
    if (hasCDS) {
      coding += segment(Math.max(a, record.cdsStart), Math.min(b, record.cdsEnd));
    }
    const gap = x(a) - x(previous);
    if (direction && previous > left && gap >= 12) {
      const n = Math.ceil((gap - 10) / (detail ? 30 : 20));
      for (let i = 1; i <= n; i++) {
        const cx = Math.round(x(previous) + (gap * i) / (n + 1));
        arrows += `M${cx - 2 * direction} ${y - 3}l${3 * direction} 3l${-3 * direction} 3`;
      }
    }
    previous = Math.max(previous, b);
  }

  const diagram = (
    <svg
      className={detail ? undefined : "gene-structure"}
      aria-hidden="true"
      width="100%"
      height={height}
      style={{ display: "block" }}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      fill="none"
    >
      {detail && (
        <path d="M2 22v-5H438v5M220 17v5" stroke={line} opacity={0.65} />
      )}
      <path d={segment(left, right) + arrows} stroke={line} strokeWidth={1.25} />
      {thin && (
        <path d={thin} stroke={dark ? "#45d0bd" : "#248c92"} strokeWidth={detail ? 10 : 7} />
      )}
      {coding && (
        <path d={coding} stroke={dark ? "#8bc5ff" : "#164f80"} strokeWidth={detail ? 20 : 14} />
      )}
    </svg>
  );
  if (!detail) return diagram;

  // Keep the labels at their natural type size as the diagram resizes.
  return (
    <svg
      className="gene-structure"
      aria-hidden="true"
      width="100%"
      height={height}
      style={{ display: "block" }}
      fontSize={11}
      fill={dark ? "#c4d7e7" : "#476077"}
    >
      {diagram}
      {end - start > 1 && (
        <>
          <text x={2} y={12}>{bp.format(start + 1)}</text>
          <text x="100%" dx={-2} y={12} textAnchor="end">{bp.format(end)}</text>
        </>
      )}
      {end - start !== 2 && (
        <text x="50%" y={12} textAnchor="middle">{bp.format(Math.ceil((start + end) / 2))}</text>
      )}
    </svg>
  );
}

export default memo(GeneStructure);
