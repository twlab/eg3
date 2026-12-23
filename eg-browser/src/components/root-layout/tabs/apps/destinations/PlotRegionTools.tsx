import { useEffect, useMemo, useRef, useState } from "react";
import { DisplayedRegionModel, RegionSet, type Genome } from "wuepgg3-track";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession } from "@/lib/redux/slices/browserSlice";
import { changeRegionSet } from "@/lib/redux/regionSets";
import Button from "@/components/ui/button/Button";
import type { HeatLayout, PlotAnalysis } from "./plotAnalysis";
import { createPlotSet, selectedRegionIndices } from "./plotRegionSet";
import type { ProfileOrder } from "./profileOrder";
import { inputLayout } from "./plotHeat";
import OrderWorker from "./profileOrder.worker?worker";

export const orderLabels = {
  original: "Region set order",
  high: "Highest mean first",
  low: "Lowest mean first",
  peak: "Peak position (5′ → 3′)",
  cluster: "Cluster by signal",
};

interface Props {
  analysis: PlotAnalysis;
  genome: Genome;
  layout?: HeatLayout;
  arrange: (layout?: HeatLayout) => void;
  selected: ReadonlySet<number>;
  clearSelection: () => void;
  onOrdering: (active: boolean) => void;
}

export default function PlotRegionTools({ analysis, layout, arrange, genome, selected, clearSelection, onOrdering }: Props) {
  const [pending, setPending] = useState<{ order: ProfileOrder; k: number }>();
  const worker = useRef<Worker | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [group, setGroup] = useState("all");
  useEffect(() => () => worker.current?.terminate(), []);
  const scatter = analysis.kind === "scatter";
  const multi = !!analysis.comparisons?.length;
  const order = pending?.order ?? layout?.order ?? "original";
  const k = pending?.k ?? layout?.k ?? 3;
  const clustered = layout?.order === "cluster";
  const counts = useMemo(() => {
    const byCluster = new Map<number, number>();
    if (layout?.order === "cluster") for (const index of layout.indices) {
      const g = layout.groups[index];
      byCluster.set(g, (byCluster.get(g) ?? 0) + 1);
    }
    return byCluster;
  }, [layout]);

  function stop() {
    worker.current?.terminate();
    worker.current = null;
    setPending(undefined);
    onOrdering(false);
  }

  function reorder(next: ProfileOrder, count: number) {
    if (analysis.kind !== "heatmap") return;
    stop();
    setError("");
    setEditing(false);
    setGroup("all");
    if (next === "original") {
      arrange({ ...inputLayout(analysis.regions, count), shared: layout?.shared });
      return;
    }
    const fail = () => {
      stop();
      setError("Could not order these rows. Try a smaller set.");
    };
    try {
      const task = new OrderWorker();
      worker.current = task;
      setPending({ order: next, k: count });
      onOrdering(true);
      task.onerror = task.onmessageerror = () => { if (task === worker.current) fail(); };
      task.onmessage = ({ data }: MessageEvent<Pick<HeatLayout, "indices" | "groups">>) => {
        if (task !== worker.current) return;
        stop();
        arrange({ ...data, order: next, k: count, shared: layout?.shared });
      };
      task.postMessage({ order: next, k: count, values: analysis.values,
        coveredBases: analysis.version === 2 ? analysis.coveredBases : undefined });
    } catch {
      fail();
    }
  }

  const indices = useMemo(() => {
    if (scatter) return selected.size ? selectedRegionIndices(analysis, selected) : [];
    if (!layout) return analysis.regions.map((_, i) => i).reverse();
    return group === "all" ? layout.indices : layout.indices.filter(i => layout.groups[i] === Number(group));
  }, [analysis, layout, scatter, selected, group]);
  const formKey = useMemo(() => scatter ? indices.join(",") : group, [scatter, indices, group]);
  const subset = group === "0" ? "Unassigned" : "Cluster " + group;
  const suffix = scatter ? "Selection" : group !== "all" ? subset : orderLabels[order];
  const missing = counts.get(0) ?? 0;
  const groups = counts.size - Number(missing > 0);
  return <div className="eg-plot-regions">
    <div className="eg-app-row">
      {scatter ? <>
        {!indices.length && <span>Use Box select or Lasso select to make a region set.</span>}
        {!!indices.length && <button type="button" className="eg-plot-clear" onClick={clearSelection}>Clear selection</button>}
      </> : <>
        <label>Rows
          <select value={!pending && !layout ? "legacy" : order} onChange={e => reorder(e.target.value as ProfileOrder, k)}>
            {!layout && <option value="legacy" disabled>Saved order (bottom first)</option>}
            {Object.entries(orderLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        {order === "cluster" && <label>Clusters
          <select value={k} onChange={e => reorder("cluster", Number(e.target.value))}>
            {[2, 3, 4, 5, 6].map(n => <option key={n}>{n}</option>)}
          </select>
        </label>}
        {multi && layout && <label>
          <input type="checkbox" disabled={!!pending} checked={!!layout.shared}
            onChange={e => arrange({ ...layout, shared: e.target.checked })} />
          Shared scale
        </label>}
      </>}
      {pending ? <span role="status">Ordering rows… <button type="button" onClick={stop}>Cancel</button></span>
        : (!scatter || !!indices.length) && <Button outlined onClick={() => setEditing(!editing)}>
          {editing ? "Cancel" : "Create region set"}
        </Button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {!pending && clustered && <p role="status">
      {groups ? [...counts].filter(([g]) => g).map(([g, n]) => "C" + g + " · " + n).join("　") : "No complete profiles."}
      {!!missing && "　Unassigned · " + missing}
      {"　"}K-means uses complete profiles with the most common bin count{multi ? " in the first track" : ""}.
    </p>}
    {!pending && multi && !clustered && <p>Rows align across tracks. The first track determines the order.</p>}
    {editing && !!indices.length && <>
      {clustered && <label>Save rows
        <select value={group} onChange={e => setGroup(e.target.value)}>
          <option value="all">All rows ({layout.indices.length})</option>
          {[...counts].map(([g, n]) => <option key={g} value={g}>{g ? "Cluster " + g : "Unassigned"} ({n})</option>)}
        </select>
      </label>}
      <SaveSet key={formKey} analysis={analysis} indices={indices}
        suggested={analysis.setName + " · " + suffix} genome={genome} />
    </>}
  </div>;
}

function SaveSet({ analysis, indices, suggested, genome }: {
  analysis: PlotAnalysis; indices: number[]; suggested: string; genome: Genome;
}) {
  const session = useAppSelector(selectCurrentSession);
  const dispatch = useAppDispatch();
  const [name, setName] = useState(suggested);
  const [error, setError] = useState("");
  const [savedId, setSavedId] = useState<string>();
  if (!session) return null;
  const sets = session.regionSets;
  const created = savedId && sets.find(s => s.id === savedId);
  if (created) return <div className="eg-app-row">
    <span role="status">Saved “{created.name}” in Region Set View.</span>
    <Button outlined disabled={session.selectedRegionSet?.id === created.id} onClick={() => {
      const coordinate = new DisplayedRegionModel(RegionSet.deserialize(created).makeNavContext()).currentRegionAsInput();
      dispatch(changeRegionSet(session.id, { type: "view", set: created, coordinate }));
    }}>Enter View</Button>
  </div>;

  return <form onSubmit={e => {
    e.preventDefault();
    if (sets.some(s => s.name === name.trim())) return setError("That name is in use. Choose another name.");
    try {
      const set = createPlotSet(analysis, indices, name, genome, !!session.customGenome, session.genomeId);
      // Check that the new windows are navigable before adding the set.
      const coordinate = new DisplayedRegionModel(RegionSet.deserialize(set).makeNavContext()).currentRegionAsInput();
      const id = dispatch(changeRegionSet(session.id, { type: "save", set, original: null, coordinate }));
      if (id) setSavedId(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create this region set.");
    }
  }}>
    <div className="eg-app-row">
      <label className="eg-app-field">New set name
        <input value={name} onChange={e => { setName(e.target.value); setError(""); }} />
      </label>
      <Button type="submit" disabled={!name.trim()}>Save set</Button>
    </div>
    <p>{indices.length} {indices.length === 1 ? "region" : "regions"} · {indices.slice(0, 3).map(i => analysis.regions[i].name).join(", ")}
      {indices.length > 3 && " …"} · Includes plotted flanks.</p>
    {error && <p role="alert">{error}</p>}
  </form>;
}
