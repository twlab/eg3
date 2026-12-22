import { useState } from "react";
import type { IGenome } from "wuepgg3-track";
import { validateGenomeEdits } from "wuepgg3-track/src/genome-hub/LocalGenomeRepository";
import { genomeLabel } from "@/lib/redux/slices/genomeHubSlice";
import { updateLocalGenome } from "@/lib/redux/thunk/genome-hub";
import { useAppDispatch } from "@/lib/redux/hooks";
import PanelDialog from "../ui/panel/PanelDialog";
import GenomeAnnotationsEditor, { type GenomeAnnotationChange } from "./GenomeAnnotationsEditor";

interface Props {
  genome: IGenome;
  onBack: (saved?: IGenome) => void;
}

export default function EditGenome({ genome, onBack }: Props) {
  const dispatch = useAppDispatch();
  const [name, setName] = useState(genomeLabel(genome));
  const [region, setRegion] = useState<string>(genome.defaultRegion ?? "");
  const [genes, setGenes] = useState<GenomeAnnotationChange>({ dirty: false });
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState("");
  const [discard, setDiscard] = useState(false);
  const { dirty, error, ...trackChanges } = genes;
  const changed = dirty || name !== genomeLabel(genome) || region !== genome.defaultRegion;
  const changes = { name, defaultRegion: region, ...trackChanges };
  let problem = "";
  try {
    validateGenomeEdits(genome, changes);
  } catch (e) {
    problem = (e as Error).message;
  }

  async function save() {
    if (problem || error || !changed || saving) return;
    setSaving(true);
    try {
      const saved = await dispatch(updateLocalGenome({ genome, changes })).unwrap();
      onBack(saved);
    } catch (e) {
      setFailure((e as Error).message || "Could not save this genome.");
      setSaving(false);
    }
  }

  function cancel() {
    if (saving) return;
    if (changed) setDiscard(!discard);
    else onBack();
  }

  return <PanelDialog title="Edit genome" width="40rem" onClose={cancel} closeOnBackdrop={false}
    subtitle={genome.id + " · " + genome.chromosomes.length.toLocaleString() + (genome.chromosomes.length === 1 ? " sequence" : " sequences")}>
    <form className="eg-genome-manager" onSubmit={event => { event.preventDefault(); if (!discard) void save(); }}
      onChange={() => setFailure("")} noValidate>
      <fieldset disabled={saving || discard} className="gm-fields">
        <div className="gm-definition">
          <label>Display name
            <input type="text" value={name} maxLength={120} required onChange={e => setName(e.target.value)} />
          </label>
          <label>Opening region
            <input type="text" value={region} required spellCheck={false} onChange={e => setRegion(e.target.value)} />
          </label>
        </div>
        <p className="gm-note">The assembly ID and sequence lengths stay fixed. Existing sessions keep their tracks and position.</p>
        {problem && <p className="gm-error" role="alert">{problem}</p>}
        <GenomeAnnotationsEditor genome={genome} onChange={setGenes} />
      </fieldset>
      {failure && <p role="alert" className="gm-error">{failure}</p>}
      {discard ? <div className="gm-footer">
        <strong role="alert">Discard unsaved changes?</strong>
        <button type="button" className="eg-action eg-outline" autoFocus onClick={() => setDiscard(false)}>Keep editing</button>
        <button type="button" className="eg-action gm-danger" onClick={() => onBack()}>Discard</button>
      </div> : <div className="gm-footer">
        <span className="gm-note">Changes apply on this device</span>
        <button type="button" className="eg-action eg-outline" disabled={saving} onClick={cancel}>Cancel</button>
        <button type="submit" className="eg-action" disabled={saving || !changed || !!problem || !!error}>
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>}
    </form>
  </PanelDialog>;
}
