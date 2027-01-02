import { useState } from "react";
import { siteCatalog, type SiteCatalog } from "@/lib/genomeCatalog";
import { nativeCandidate, nativeTrackLink, type NativeCandidate } from "./nativeLocusLink";
import type { Lane } from "./projection";

const actionClass = "eg-pg-native-action";

function CheckTracks({ candidate, catalog }: { candidate: NativeCandidate; catalog: SiteCatalog }) {
  const [status, setStatus] = useState<"idle" | "busy" | "unavailable" | { href: string }>("idle");
  const locus = candidate.id + " · " + candidate.position;

  async function check() {
    setStatus("busy");
    const href = await nativeTrackLink(candidate, catalog, catalog.browserUrl ?? window.location.href);
    setStatus(href ? { href } : "unavailable");
  }

  if (typeof status === "object") {
    const title = "Open tracks for the full HPRC donor interval in a new tab · " + locus;
    return <a className={actionClass} href={status.href} target="_blank" rel="noopener noreferrer"
      title={title} aria-label={title}>Open tracks ↗</a>;
  }
  const busy = status === "busy";
  const title = status === "unavailable"
    ? "Unavailable. Retry checking the donor interval and HPRC tracks · " + locus
    : "Check tracks for the full HPRC donor interval in the UCSC assembly · " + locus;
  return <button className={actionClass} type="button" title={title} aria-label={title}
    disabled={busy} aria-busy={busy} onClick={check}>
    {busy ? "Checking…" : status === "unavailable" ? "Unavailable" : "Check tracks"}
  </button>;
}

export default function NativeLocus({ lane }: { lane: Lane }) {
  const candidate = nativeCandidate(lane, siteCatalog);
  if (!candidate || !siteCatalog) {
    return <span className={actionClass} title="No matching HPRC Release 2 assembly or complete donor interval">Unavailable</span>;
  }
  // A pan or a different haplotype invalidates even an in-flight check.
  return <CheckTracks key={candidate.id + "/" + candidate.position} candidate={candidate} catalog={siteCatalog} />;
}
