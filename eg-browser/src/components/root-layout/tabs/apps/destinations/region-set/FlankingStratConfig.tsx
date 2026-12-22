import { FlankingStrategy } from "wuepgg3-track";

interface FlankingStratConfigProps {
  strategy: FlankingStrategy;
  onNewStrategy: (strategy: FlankingStrategy) => void;
}

export default function FlankingStratConfig({ strategy, onNewStrategy }: FlankingStratConfigProps) {
  return (
    <div className="eg-panel-section">
      <h4 className="eg-panel-heading">Flanking region</h4>
      <div className="eg-app-row">
        {(["upstream", "downstream"] as const).map(key => (
          <label key={key} className="eg-app-field">
            {key === "upstream" ? "Upstream bases" : "Downstream bases"}
            <input
              type="number"
              min={0}
              step={1}
              required
              aria-invalid={!Number.isSafeInteger(strategy[key]) || strategy[key] < 0}
              value={Number.isFinite(strategy[key]) ? strategy[key] : ""}
              onChange={event => onNewStrategy(strategy.cloneAndSetProp(key, event.target.valueAsNumber))}
            />
          </label>
        ))}
        <label className="eg-app-field">
          Surrounding
          <select
            value={strategy.type}
            onChange={event => onNewStrategy(strategy.cloneAndSetProp("type", Number(event.target.value)))}
          >
            <option value={FlankingStrategy.SURROUND_ALL}>Whole region</option>
            <option value={FlankingStrategy.SURROUND_START}>Region start</option>
            <option value={FlankingStrategy.SURROUND_END}>Region end</option>
          </select>
        </label>
      </div>
    </div>
  );
}
