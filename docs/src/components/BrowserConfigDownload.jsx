import React, { useState } from "react";

// Only export the public fields from this stack's BrowserConfig output.
// Never echo arbitrary JSON (e.g. an accidentally pasted credential) into a site file.
function publicConfig(text) {
  try {
    const { apiUrl, sessionProvider, features, accounts } = JSON.parse(text);
    const region = typeof apiUrl === "string" &&
      /^https:\/\/[a-z0-9]+\.execute-api\.([a-z0-9-]+)\.amazonaws\.com$/.exec(apiUrl)?.[1];
    if (!region || sessionProvider !== "api" || features.remoteSessions !== true ||
        typeof features.tinyUrl !== "boolean") return null;
    if (features.goLive !== undefined && typeof features.goLive !== "boolean") return null;
    if (features.accounts === false && accounts === undefined) {
      return {
        apiUrl, sessionProvider,
        features: { remoteSessions: true, accounts: false, tinyUrl: features.tinyUrl, goLive: features.goLive },
      };
    }
    if (features.accounts !== true || accounts.google !== false || typeof accounts.persistSignIn !== "boolean") return null;
    const { clientId, domain, issuer, persistSignIn } = accounts;
    if (typeof clientId !== "string" || !/^[a-z0-9]{1,128}$/.test(clientId) ||
        typeof issuer !== "string" ||
        /^https:\/\/cognito-idp\.([a-z0-9-]+)\.amazonaws\.com\/\1_[a-zA-Z0-9]+$/.exec(issuer)?.[1] !== region ||
        typeof domain !== "string" || !/^https:\/\/eg3-[a-z0-9-]+\.auth\.[a-z0-9-]+\.amazoncognito\.com$/.test(domain) ||
        !domain.endsWith(`.auth.${region}.amazoncognito.com`)) return null;
    return {
      apiUrl, sessionProvider,
      features: { remoteSessions: true, accounts: true, tinyUrl: features.tinyUrl, goLive: features.goLive },
      accounts: { issuer, domain, clientId, google: false, persistSignIn },
    };
  } catch {
    return null;
  }
}

export default function BrowserConfigDownload() {
  const [text, setText] = useState("");
  const [washu, setWashu] = useState(false);
  const config = publicConfig(text);
  if (config && washu) {
    config.genomeCatalogUrl = "https://washu-track-host.s3.amazonaws.com/public/eg3/genomes/index.json";
  }
  const invalid = Boolean(text.trim() && !config);
  return (
    <div className="card padding--md margin-bottom--lg" style={{ border: "1px solid var(--ifm-color-emphasis-300)" }}>
      <label htmlFor="mirror-output"><strong>BrowserConfig</strong> from your stack’s Outputs tab</label>
      <small id="mirror-hint">This form works locally in your browser. Paste only the public output.</small>
      <textarea id="mirror-output" rows={4} autoComplete="off" spellCheck={false}
        style={{ font: "inherit", fontFamily: "var(--ifm-font-family-monospace)", fontSize: "0.85rem",
          padding: "0.65rem", margin: "0.6rem 0", resize: "vertical", borderRadius: 5, color: "inherit",
          background: "var(--ifm-background-color)", border: "1px solid var(--ifm-color-emphasis-500)" }}
        aria-invalid={invalid} aria-describedby="mirror-hint mirror-result" value={text}
        onChange={event => setText(event.target.value)}
        placeholder="Paste the complete JSON value here" />
      <div id="mirror-result" role="status" style={{ overflowWrap: "anywhere" }}>
        {invalid && <small className="text--danger">Copy the whole BrowserConfig value, including the opening and closing braces. Leave out the label.</small>}
        {config && <small>Check that this matches your stack’s ApiUrl before downloading. <strong>{config.apiUrl}</strong></small>}
      </div>
      <label className="margin-top--sm">
        <input type="checkbox" checked={washu} onChange={event => setWashu(event.target.checked)} />{" "}
        Include WashU’s published GenomeHubs
      </label>
      <small>Loads Tree of Life, T2T Pedigree and GenArk from WashU’s public catalog.
        The catalog updates independently of your site.</small>
      <div className="margin-top--sm">
        {config ? (
          <a className="button button--primary" download="config.json"
            href={"data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(config, null, 2) + "\n")}>
            Download config.json
          </a>
        ) : <button className="button button--primary" type="button" disabled>Download config.json</button>}
        {(text || washu) && <button type="button" className="button button--link" onClick={() => { setText(""); setWashu(false); }}>Clear</button>}
      </div>
    </div>
  );
}
