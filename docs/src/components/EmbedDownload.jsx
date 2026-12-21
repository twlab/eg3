import React from "react";
import useBaseUrl from "@docusaurus/useBaseUrl";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import release from "@site/embed-release.json";

export default function EmbedDownload() {
  const { siteConfig } = useDocusaurusContext();
  const version = siteConfig.customFields?.previewEmbedVersion || release.version;
  const filename = `twlab-eg-${version}.tgz`;
  const url = useBaseUrl(`/downloads/embed/${filename}`);
  return (
    <>
      <a className="button button--secondary margin-bottom--md" href={url} download>
        Download @twlab/eg {version} (TGZ)
      </a>
      {version !== release.version && (
        <p>This preview builds {version} from source. The public guide offers {release.version}.</p>
      )}
      <p>To install the downloaded package, run <code>npm install ./{filename}</code> in its directory.</p>
    </>
  );
}
