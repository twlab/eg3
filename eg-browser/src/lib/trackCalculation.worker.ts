import { workerLocalFetchTypeMap, textFetchTypeMap } from "wuepgg3-track/src/getLocalData/localFetchTypeMap";
import { createSignalReader } from "wuepgg3-track/src/getRemoteData/fetchTypeMap";
import { PlotReadError, readFullSignal } from "./regionPlot";
import { calculateSignal, TrackMathError } from "./trackMath";
import { bedGraphResult, type Calculation, type CalculationMessage } from "./trackCalculation";

const send = (message: CalculationMessage) => self.postMessage(message);

// One disposable worker per calculation. Stop outstanding reads and free the
// decoded records and file indexes together when the panel closes.
self.onmessage = async ({ data }: MessageEvent<Calculation>) => {
  const { windows, tracks, operation } = data;
  const inputs = [];
  let budget = 1_000_000;
  try {
    for (const [index, track] of tracks.entries()) {
      send({ progress: "Reading track " + (index + 1) + " of " + tracks.length + "…" });
      const read = track.fileObj instanceof File
        ? (track.isText ? textFetchTypeMap : workerLocalFetchTypeMap)[track.type]
        : createSignalReader();
      const rows = await readFullSignal(windows, track, read, undefined, budget);
      for (const row of rows) budget -= row.length;
      inputs.push(rows);
    }
    const segments = calculateSignal(windows, inputs, data);
    if (!segments.length) {
      const reason = operation === "ratio" ? " Check the denominator and pseudocount."
        : operation === "log2" ? " Both scores must be positive after adding the pseudocount." : "";
      send({ error: "No calculable bases. Check the selected region and track coverage." + reason });
    } else {
      send(bedGraphResult(segments));
    }
  } catch (error) {
    send({ error: error instanceof TrackMathError || error instanceof PlotReadError
      ? error.message
      : "Could not read track " + (inputs.length + 1) + ". Check the file, index and permissions, then try again." });
  }
};
