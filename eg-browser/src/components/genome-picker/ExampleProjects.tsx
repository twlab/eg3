import { lazy, Suspense, useState } from "react";
import { ArrowDownTrayIcon, ArrowTopRightOnSquareIcon } from "@heroicons/react/24/outline";
import { examples, type Example } from "@/lib/genomeProject/examples";
import PanelDialog from "../ui/panel/PanelDialog";
import "./exampleProjects.css";

const OpenGenomeProject = lazy(() => import("../genome-hub/OpenGenomeProject"));

export default function ExampleProjects({ onChoose }: { onChoose: () => void }) {
  const [selected, setSelected] = useState<Example>();
  const close = () => setSelected(undefined);

  return <>
    <div className="eg-example-projects" role="group" aria-label="Example projects">
      <strong>Try a project</strong>
      {examples.map(example => (
        <button key={example.id} type="button" aria-haspopup="dialog" onClick={() => {
          onChoose();
          setSelected(example);
        }}>
          <ArrowDownTrayIcon width={15} aria-hidden />
          {example.label} · {example.gene}
          <span>{example.size}</span>
        </button>
      ))}
      <a href="https://epgg.github.io/use-the-browser/real-genomes" target="_blank" rel="noopener noreferrer">
        Walkthrough <ArrowTopRightOnSquareIcon width={14} aria-hidden />
      </a>
    </div>
    {selected && (
      <PanelDialog title={selected.label + " · " + selected.gene} onClose={close} width="39rem">
        <div className="px-4 py-2">
          <Suspense fallback={<p role="status">Loading project options…</p>}>
            <OpenGenomeProject collection="Example projects" example={selected} onCancel={close} />
          </Suspense>
        </div>
      </PanelDialog>
    )}
  </>;
}
