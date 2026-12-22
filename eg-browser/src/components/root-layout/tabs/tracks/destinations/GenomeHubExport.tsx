import { useContext, useState } from "react";
import { PagePortalContext } from "wuepgg3-track";
import { assemblyBrowserLink } from "@/lib/assemblyLink";
import { CheckCircleIcon } from "@heroicons/react/24/outline";
import { hubFolder, type HubOptions } from "@/lib/genomeProject/hubOptions";
import Button from "@/components/ui/button/Button";

const guide = <a className="eg-import-link" href="https://epgg.github.io/genomehub#export-from-browser"
  target="_blank" rel="noopener noreferrer">Hosting guide ↗</a>;

interface HubFieldsProps {
  id: string;
  hub: HubOptions;
  disabled: boolean;
  problem: string;
  onId: (value: string) => void;
  onChange: (next: HubOptions) => void;
}

export function HubFields({ id, hub, disabled, problem, onId, onChange }: HubFieldsProps) {
  return <fieldset className="eg-hub-export" disabled={disabled}>
    <p>Prepare one assembly for a public website.{" "}
      {guide}
    </p>
    <div className="eg-hub-fields">
      <label className="eg-import-field">
        <span>Hub name</span>
        <input value={hub.label} maxLength={240} onChange={e => onChange({ ...hub, label: e.target.value })} />
      </label>
      <label className="eg-import-field">
        <span>Species</span>
        <input value={hub.species} maxLength={240} onChange={e => onChange({ ...hub, species: e.target.value })} />
      </label>
      <label className="eg-import-field">
        <span>Assembly ID</span>
        <input value={id} maxLength={128} spellCheck={false} onChange={e => onId(e.target.value)} />
      </label>
    </div>
    <label className="eg-import-field">
      <span>Public folder URL</span>
      <input type="url" spellCheck={false} autoComplete="off" value={hub.folder}
        placeholder="https://data.example.org/genomes/demo/"
        onChange={e => onChange({ ...hub, folder: e.target.value })} />
    </label>
    {problem && hub.folder ? <p className="eg-import-error" role="alert">{problem}</p>
      : <p className="eg-import-hint">{problem
        ? "Use the final HTTPS folder on S3 or a web server. Leave out credentials and query parameters."
        : <>Catalog address · <strong>{hubFolder(hub.folder)}index.json</strong></>}</p>}
  </fieldset>;
}

function CopyField({ text, action }: { text: string; action: string }) {
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Copied");
    } catch {
      setMessage("Select the text to copy it manually.");
    }
  }
  return <div className="eg-hub-copy">
    <code>{text}</code>
    <button type="button" className="eg-import-link" onClick={copy}>{action}</button>
    {message && <span role="status" className="eg-import-hint">{message}</span>}
  </div>;
}

interface ResultProps { file: string; folder: string; id: string; edit: () => void }

export function HubResult({ file, folder, id, edit }: ResultProps) {
  const assembly = folder + id + ".json";
  // A full React embed lives on a host page that doesn't handle Browser links.
  const base = useContext(PagePortalContext) ? "https://epigenomegateway.wustl.edu/browser/" : window.location.href;
  return <section className="eg-import eg-project eg-hub-result" aria-label="GenomeHub download">
    <h3 role="status"><CheckCircleIcon width={20} aria-hidden />Ready to host</h3>
    <p>Extract <strong>{file}</strong> and upload the contents to <strong>{folder}</strong>.
      Upload <strong>index.json</strong> last. No files have been uploaded yet.</p>
    <div>
      <h4>Share one assembly</h4>
      <p>After hosting, send the Browser link to let readers review and open this assembly.</p>
      <CopyField text={assemblyBrowserLink(assembly, base)} action="Copy Browser link" />
      <p>Use the JSON address for an embed or to download the assembly.</p>
      <CopyField text={assembly} action="Copy assembly URL" />
    </div>
    <div>
      <h4>Set up a dedicated mirror</h4>
      <p>Use this field in your mirror’s <strong>config.json</strong>. If your catalog already
        lists other assemblies, add this assembly to that catalog instead.</p>
      <CopyField text={'"genomeCatalogUrl": ' + JSON.stringify(folder + "index.json")} action="Copy setting" />
    </div>
    <div className="eg-import-actions">
      {guide}
      <Button onClick={edit} outlined>Edit export</Button>
    </div>
  </section>;
}
