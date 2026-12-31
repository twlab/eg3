import { BigWig } from "@gmod/bbi";
import { openCustomBbi } from "./customBbi";
import type { NativeCandidate } from "./nativeLocusLink";
import { readBigWigWindow, signalIntervals } from "./nativeMethylationData";
import type { SignalInterval } from "./signalProjection";

export async function readCustomBigWig(
  input: File | string, donor: NativeCandidate, size: number, signal: AbortSignal,
): Promise<SignalInterval[]> {
  const { reader, ref, unreadable } = await openCustomBbi(BigWig, "BigWig", input, donor, size, signal);
  const { start, end } = donor;
  const features = await readBigWigWindow(reader, ref, start, end, signal).catch(unreadable);
  return signalIntervals(features, start, end);
}
