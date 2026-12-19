import { refBedSearchIndex } from "./refBedSearchIndex";

interface SearchFields {
  type: string;
  url: string;
  searchIndex?: string | null;
  searchTrix?: string;
  searchTrixIndex?: string;
  options?: Record<string, unknown>;
}

function webUrl(value: string) {
  if (!/^https?:\/\/[^/]/i.test(value) || /[\s\\]/.test(value)) return;
  try {
    const url = new URL(value);
    if (!url.username && !url.password) return url;
  } catch {
    // Incomplete URL while typing.
  }
}

const urlHint = "Enter an HTTP or HTTPS URL without embedded credentials.";

function trixFields(state: SearchFields) {
  // Editing a dedicated field overrides Options JSON. Clearing .ix disables both.
  const configured = state.options?.searchTrix;
  const ix = state.searchTrix ?? configured ?? "";
  const value = typeof ix === "string" ? ix : "";
  const url = value.trim();
  const changed = typeof configured === "string" && configured.trim() !== url;
  const ixx = state.searchTrix !== undefined && !url
    ? ""
    : state.searchTrixIndex ?? (changed ? "" : state.options?.searchTrixIndex ?? "");
  const indexValue = typeof ixx === "string" ? ixx : "";
  const index = indexValue.trim();
  const file = state.url.trim();
  const fileError = file && !webUrl(file) ? urlHint : "";
  const parsed = webUrl(url);
  const error = typeof ix !== "string" || (url && !parsed) ? urlHint : "";
  // An access token for .ix must never be reused for a second resource.
  const suggested = parsed?.pathname.endsWith(".ix") && !/[?#]/.test(url) ? url + "x" : "";
  let indexError = "";
  if (typeof ixx !== "string" || (index && !webUrl(index))) indexError = urlHint;
  else if (index && !url) indexError = "Provide the matching .ix file to enable gene search.";
  else if (url && !error && !index && !suggested) indexError = "Enter the separate .ixx URL for this .ix file.";

  const options = { ...state.options };
  delete options.searchIndex;
  delete options.searchTrix;
  delete options.searchTrixIndex;
  if (url && !error && !indexError) {
    options.searchTrix = url;
    options.searchTrixIndex = index || suggested;
  }
  return { value, indexValue, suggested, fileError, error, indexError, options };
}

export function remoteTrackSearch(state: SearchFields) {
  const type = state.type.toLowerCase();
  const trix = type === "biggenepred" ? trixFields(state) : null;
  const refBed = type === "refbed" ? refBedSearchIndex(state) : null;
  const options = trix?.options ?? refBed?.options ?? { ...state.options };
  if (!trix) {
    delete options.searchTrix;
    delete options.searchTrixIndex;
  }
  const valid = (!refBed || refBed.valid) && !trix?.fileError && !trix?.error && !trix?.indexError;
  return { refBed, trix, options, valid };
}
