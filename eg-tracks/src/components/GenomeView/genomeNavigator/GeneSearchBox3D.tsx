import type Gene from "../../../models/Gene";
import GeneSearchBoxBase from "./GeneSearchBoxBase";

/**
 * gene search box for 3d module.
 *
 * @author Daofeng Li
 */

interface GeneSearchBox3DProps {
  color: string;
  background: string;
  setGeneCallback: (gene: Gene) => void;
  genomeConfig: any;
}

export default function GeneSearchBox3D({ setGeneCallback, ...props }: GeneSearchBox3DProps) {
  return <GeneSearchBoxBase {...props} onGeneSelected={setGeneCallback} simpleMode />;
}
