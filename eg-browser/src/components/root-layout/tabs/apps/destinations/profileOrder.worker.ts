import { orderProfiles, type ProfileOrder } from "./profileOrder";
import type { HeatMatrix } from "./plotAnalysis";

type Request = HeatMatrix & { order: ProfileOrder; k: number };

self.onmessage = ({ data }: MessageEvent<Request>) => {
  const { values, coveredBases, order, k } = data;
  self.postMessage(orderProfiles(values, coveredBases, order, k));
};
