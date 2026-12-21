import { parsePublicFasta, type PublicFasta } from "wuepgg3-track/src/genome-hub/publicFasta";

// Older installed assemblies could contain arbitrary unrecognized JSON fields.
// Never treat a malformed or signed address as a reusable public reference.
export function savedPublicFasta(input: unknown): PublicFasta | undefined {
  if (!input) return;
  try {
    return parsePublicFasta(input);
  } catch {
    return;
  }
}

export function samePublicFasta(a: PublicFasta | undefined, b: PublicFasta | undefined) {
  return a?.url === b?.url && a?.fai === b?.fai && a?.gzi === b?.gzi;
}
