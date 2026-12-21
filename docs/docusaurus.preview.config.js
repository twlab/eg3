import config from "./docusaurus.config.js";
import source from "../eg-browser/embed/package.json";

// Local preview downloads come from this checkout. Pages uses the pinned npm archive.
export default {
    ...config,
    customFields: { ...config.customFields, previewEmbedVersion: source.version },
};
