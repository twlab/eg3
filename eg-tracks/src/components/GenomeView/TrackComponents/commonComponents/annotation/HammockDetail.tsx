import { getHammockDetails } from "../../../../../models/Hammock";
import type { IntervalFeature } from "./IntervalDetail";

const SHOWN_ELSEWHERE = new Set(["name", "strand", "scorelst"]);

interface Props {
  feature: IntervalFeature;
  scoreNames?: string[];
  scoreIndex?: number;
}

export default function HammockDetail({ feature, scoreNames = [], scoreIndex = 0 }: Props) {
  const { scores, fields } = getHammockDetails(feature);
  const otherFields = Object.keys(fields).filter(key => !SHOWN_ELSEWHERE.has(key));
  if (!scores.length && !otherFields.length) return null;

  return (
    <dl className="eg-detail-fields">
      {scores.map((score, i) => (
        <div key={"score-" + i}>
          <dt>{scoreNames[i] || (scores.length > 1 ? "Score " + (i + 1) : "Score")}</dt>
          <dd>{i === scoreIndex ? <strong>{score}</strong> : score}</dd>
        </div>
      ))}
      {otherFields.map(key => (
        <div key={"field-" + key}>
          <dt>{key}</dt>
          <dd>{typeof fields[key] === "object" ? JSON.stringify(fields[key]) : String(fields[key])}</dd>
        </div>
      ))}
    </dl>
  );
}
