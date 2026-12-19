import { useAppSelector } from "../redux/hooks";
import { selectCurrentSession } from "../redux/slices/browserSlice";
import { IGenome } from "wuepgg3-track";
import useGenome from "./useGenome";
import { bundledCatalog, siteCatalog } from "../genomeCatalog";

export function useCurrentGenomeState() {
  const session = useAppSelector(selectCurrentSession);
  const genomeId = session?.genomeId;

  return useGenome(genomeId ?? "", session?.customGenome ?? false, siteCatalog ?? bundledCatalog);
}

export default function useCurrentGenome(): IGenome | null {
  return useCurrentGenomeState().genome;
}
