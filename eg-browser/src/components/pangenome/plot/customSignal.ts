// Attach inputs to path names, never to the current upper/lower row order.
// Keep inputs out of sessions. Only explicitly selected public URLs may leave through Share view.
export type IntervalFormat = "bed" | "bigbed";
export type InputFormat = "bigwig" | IntervalFormat;
export interface CustomSignal {
  id: `custom-${number}`;
  name: string;
  inputs: Map<string, { format: InputFormat; input: File | string }>;
  visible: boolean;
}

export function isCustomTrackUrl(input: string): boolean {
  if (!/^https:\/\//i.test(input) || /[\s#\\]/.test(input)) return false;
  try {
    const url = new URL(input);
    return !url.username && !url.password && !!url.hostname;
  } catch {
    return false;
  }
}

function formatFor(input: string | File, choice: InputFormat | "auto"): InputFormat {
  if (choice === "bigwig") return choice;
  const path = typeof input === "string" ? new URL(input).pathname : input.name;
  if (/\.(gz|bgz|tbi)$/i.test(path)) {
    throw new Error("Use plain BED or convert compressed annotations to BigBed.");
  }
  if (choice !== "auto") return choice;
  if (/\.bed$/i.test(path)) return "bed";
  if (/\.(bb|bigbed)$/i.test(path)) return "bigbed";
  throw new Error("Choose BED or BigBed in the format menu for a source without a recognized extension.");
}

export function customSignal(form: FormData, labels: string[], existing: CustomSignal[], number: number,
    choice: InputFormat | "auto" = "bigwig"): CustomSignal {
  const intervals = choice !== "bigwig";
  const name = String(form.get("name") ?? "").trim().replace(/\s+/g, " ") || (intervals ? "Intervals " : "Signal ") + number;
  if (name.length > 40) throw new Error("Use a label of 40 characters or fewer.");
  if (existing.some(s => s.name.toLowerCase() === name.toLowerCase())) {
    throw new Error("Choose a different label or remove the previous signal first.");
  }
  const inputs: CustomSignal["inputs"] = new Map();
  for (const label of labels) {
    const value = form.get(label);
    if (typeof value === "string") {
      const url = value.trim();
      if (!url) continue;
      if (!isCustomTrackUrl(url)) throw new Error("Use a direct HTTPS URL without login details or a fragment for " + label + ".");
      inputs.set(label, { format: formatFor(url, choice), input: url });
    } else if (value?.name) {
      if (!value.size) throw new Error("The file for " + label + " is empty.");
      inputs.set(label, { format: formatFor(value, choice), input: value });
    }
  }
  if (!inputs.size) throw new Error("Choose a file or enter a URL for at least one haplotype.");
  return { id: `custom-${number}`, name, inputs, visible: true };
}

export function activeSignals(tracks: CustomSignal[], labels: string[]) {
  return tracks.filter(track => track.visible && labels.some(label => track.inputs.has(label)));
}
