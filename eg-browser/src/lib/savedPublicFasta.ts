import type { PublicFasta } from "wuepgg3-track/src/genome-hub/publicFasta";
export { savedPublicFasta } from "wuepgg3-track/src/genome-hub/publicFasta";

export function samePublicFasta(a: PublicFasta | undefined, b: PublicFasta | undefined) {
  return a?.url === b?.url && a?.fai === b?.fai && a?.gzi === b?.gzi;
}
