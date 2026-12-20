import React, { useState, useEffect } from "react";
import { FlankingStrategy } from "wuepgg3-track";

interface FlankingStratConfigProps {
  strategy: FlankingStrategy;
  onNewStrategy?: (newStrat: FlankingStrategy) => void;
}

const FlankingStratConfig: React.FC<FlankingStratConfigProps> = ({
  strategy,
  onNewStrategy = () => undefined,
}) => {
  const [upstreamStr, setUpstreamStr] = useState(String(strategy.upstream));
  const [downstreamStr, setDownstreamStr] = useState(
    String(strategy.downstream),
  );

  useEffect(() => {
    setUpstreamStr(String(strategy.upstream));
  }, [strategy.upstream]);
  useEffect(() => {
    setDownstreamStr(String(strategy.downstream));
  }, [strategy.downstream]);

  const inputChanged = (
    propToChange: keyof FlankingStrategy,
    value: number | string,
  ) => {
    const newStrat = strategy.cloneAndSetProp(propToChange, value);
    onNewStrategy(newStrat);
  };

  return (
    <div className="eg-panel-section">
      <h4 className="eg-panel-heading">Flanking region</h4>
      <div className="eg-app-row">
        <label className="eg-app-field">
          Upstream bases
          <input
            type="number"
            min={0}
            value={upstreamStr}
            onChange={(e) => {
              setUpstreamStr(e.target.value);
              const val = Number.parseInt(e.target.value, 10);
              if (!isNaN(val) && val >= 0) inputChanged("upstream", val);
            }}
          />
        </label>
        <label className="eg-app-field">
          Downstream bases
          <input
            type="number"
            min={0}
            value={downstreamStr}
            onChange={(e) => {
              setDownstreamStr(e.target.value);
              const val = Number.parseInt(e.target.value, 10);
              if (!isNaN(val) && val >= 0) inputChanged("downstream", val);
            }}
          />
        </label>
        <label className="eg-app-field">
          Surrounding
          <select
            value={strategy.type}
            onChange={(event) =>
              inputChanged("type", Number.parseInt(event.target.value, 10))
            }
          >
            <option value={FlankingStrategy.SURROUND_ALL}>Whole region</option>
            <option value={FlankingStrategy.SURROUND_START}>Region start</option>
            <option value={FlankingStrategy.SURROUND_END}>Region end</option>
          </select>
        </label>
      </div>
    </div>
  );
};

export default FlankingStratConfig;
