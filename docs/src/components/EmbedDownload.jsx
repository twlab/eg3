import React from "react";
import useBaseUrl from "@docusaurus/useBaseUrl";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import release from "@site/embed-release.json";

export function useEmbedVersion() {
  const { siteConfig } = useDocusaurusContext();
  return siteConfig.customFields?.previewEmbedVersion || release.version;
}

export function supportsProjects(version) {
  const [major, minor] = version.split(".").map(Number);
  return major > 64 || (major === 64 && minor >= 2);
}

export function ProjectExample() {
  const version = useEmbedVersion();
  const url = useBaseUrl("/downloads/embed/project.html");
  if (!supportsProjects(version)) {
    return <p><strong>Source preview.</strong> These examples require @twlab/eg 64.2.0.
      The current download is {version}. To try the preview, run <code>yarn package:embed</code> in
      the EG3 checkout and serve <code>docs/static/downloads/embed/</code> locally.</p>;
  }
  return <p><a href={url} target="_blank" rel="noopener noreferrer">Try the local genome explorer</a>.
    Choose <strong>Try example</strong>, then <strong>Find gene</strong> and search for <code>DEMO1</code>.</p>;
}

export default function EmbedDownload() {
  const version = useEmbedVersion();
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
