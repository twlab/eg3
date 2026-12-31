// Attach inputs to path names, never to the current upper/lower row order.
// Keep the browser's File handles and URLs out of sessions and share links.
export interface CustomSignal {
  id: `custom-${number}`;
  name: string;
  inputs: Map<string, File | string>;
  visible: boolean;
}

export function isBigWigUrl(input: string): boolean {
  if (!/^https:\/\//i.test(input) || /[\s#\\]/.test(input)) return false;
  try {
    const url = new URL(input);
    return !url.username && !url.password && !!url.hostname;
  } catch {
    return false;
  }
}

export function customSignal(form: FormData, labels: string[], existing: CustomSignal[], number: number): CustomSignal {
  const name = String(form.get("name") ?? "").trim().replace(/\s+/g, " ") || "Signal " + number;
  if (name.length > 40) throw new Error("Use a label of 40 characters or fewer.");
  if (existing.some(s => s.name.toLowerCase() === name.toLowerCase())) {
    throw new Error("Choose a different label or remove the previous signal first.");
  }
  const inputs = new Map<string, File | string>();
  for (const label of labels) {
    const value = form.get(label);
    if (typeof value === "string") {
      const url = value.trim();
      if (!url) continue;
      if (!isBigWigUrl(url)) throw new Error("Use a direct HTTPS URL without login details or a fragment for " + label + ".");
      inputs.set(label, url);
    } else if (value?.name) {
      if (!value.size) throw new Error("The file for " + label + " is empty.");
      inputs.set(label, value);
    }
  }
  if (!inputs.size) throw new Error("Choose a BigWig file or enter a URL for at least one haplotype.");
  return { id: `custom-${number}`, name, inputs, visible: true };
}

export function activeSignals(tracks: CustomSignal[], labels: string[]) {
  return tracks.filter(track => track.visible && labels.some(label => track.inputs.has(label)));
}
