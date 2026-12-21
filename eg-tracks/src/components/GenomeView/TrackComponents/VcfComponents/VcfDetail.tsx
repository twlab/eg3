import React from "react";
import isEmpty from "lodash/isEmpty";
import truncate from "lodash/truncate";
import { CopyToClip } from "../commonComponents/CopyToClipboard";
import Vcf, { getVariant } from "./Vcf";
import {
  getFeatureLength,
  getFeatureLocusString,
} from "../../../../models/Feature";
import "../commonComponents/HoverToolTips/Tooltip.css";
const SAMPLE_ROWS_THRESHOLD = 10;

/**
 * Box that contains details when a VCF is clicked.
 *
 * @author Daofeng Li
 */
interface VcfDetailProps {
  vcf: Vcf;
}
class VcfDetail extends React.PureComponent<VcfDetailProps> {
  render() {
    const { vcf } = this.props;
    const variant = getVariant(vcf);

    const vcfId = variant?.ID ?? "";

    let linkOut,
      trimmed = {};
    if (vcfId) {
      if (vcfId.length === 1) {
        const ncbiURL = `https://www.ncbi.nlm.nih.gov/snp/${vcfId[0]}`;
        linkOut = (
          <a href={ncbiURL} target="_blank" rel="noopener noreferrer">
            {vcfId[0]}
            <span role="img" aria-label="dbSNP">
              🔗
            </span>
          </a>
        );
      } else {
        linkOut = vcfId.map((rs) => (
          <a
            key={rs}
            href={`https://www.ncbi.nlm.nih.gov/snp/${rs}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {rs}
            <span role="img" aria-label="dbSNP">
              🔗
            </span>
          </a>
        ));
      }
    }
    let sampleKeys: any = null;
    if (variant?.SAMPLES) {
      {
        sampleKeys = Object.keys(variant?.SAMPLES);
        sampleKeys
          .slice(0, SAMPLE_ROWS_THRESHOLD)
          .forEach((k) => (trimmed[k] = variant?.SAMPLES[k]));
      }
    }

    return (
      <div>
        {vcfId ? (
          <div className="Tooltip-major-text">
            {linkOut} <CopyToClip value={vcfId.join(", ")} />
          </div>
        ) : null}
        <div>
          <table
            className="table table-sm"
            style={{ marginBottom: 0, lineHeight: 1 }}
          >
            <tbody>
              <tr>
                <th>REF</th>
                <td style={{ wordBreak: "break-all", maxWidth: "300px" }}>
                  {variant?.REF ?? ""}
                </td>
              </tr>
              <tr>
                <th>ALT</th>
                <td style={{ wordBreak: "break-all", maxWidth: "300px" }}>
                  {variant?.ALT?.join(", ") ?? ""}
                </td>
              </tr>
              <tr>
                <th>QUAL</th>
                <td>{variant?.QUAL ?? ""}</td>
              </tr>
            </tbody>
          </table>
          <div>
            {getFeatureLocusString(vcf)} ({getFeatureLength(vcf)}bp)
          </div>
          <div>{infoAsTable(variant?.INFO ?? "")}</div>
          <div>
            {sampleKeys && sampleKeys.length > 0 && (
              <span>Sample count: {sampleKeys.length}</span>
            )}
            {sampleKeys && sampleKeys.length > SAMPLE_ROWS_THRESHOLD && (
              <span>Showing first {SAMPLE_ROWS_THRESHOLD} samples:</span>
            )}
            {!isEmpty(trimmed) && samplesAsTable(trimmed)}
          </div>
        </div>
      </div>
    );
  }
}

export default VcfDetail;

const samplesAsTable = (samples) => {
  if (!samples) return null;
  const rows = Object.keys(samples);
  const cols = Object.keys(samples[rows[0]]);
  const trs = rows.map((row, idx) => {
    return (
      <tr key={idx}>
        <td>{row}</td>
        {cols.map((col, idx) => (
          <td key={idx}>
            {Array.isArray(samples[row][col])
              ? samples[row][col].join(",")
              : samples[row][col]}
          </td>
        ))}
      </tr>
    );
  });
  const header = (
    <tr>
      <th>Sample</th>
      {cols.map((col, idx) => (
        <th key={idx}>{col}</th>
      ))}
    </tr>
  );
  return (
    <table
      className="table table-bordered table-striped table-sm"
      style={{ marginBottom: 0, lineHeight: 1, fontSize: 12 }}
    >
      <tbody>
        {header}
        {trs}
      </tbody>
    </table>
  );
};

const infoAsTable = (info) => {
  if (!info) return null;
  const cols = Object.keys(info);

  const trs = (
    <tr>
      {cols.map((col, idx) => (
        <td key={idx}>
          {Array.isArray(info[col])
            ? truncate(info[col].join(","), {
                length: 75,
                separator: /[,; ]/,
              })
            : info[col]}
        </td>
      ))}
    </tr>
  );
  const header = (
    <tr>
      {cols.map((col, idx) => (
        <th key={idx}>{col}</th>
      ))}
    </tr>
  );
  return (
    <table
      className="table table-bordered table-striped table-sm"
      style={{ marginBottom: 0, lineHeight: 1, fontSize: 12 }}
    >
      <tbody>
        {header}
        {trs}
      </tbody>
    </table>
  );
};
