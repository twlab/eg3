import { useAppSelector } from "../redux/hooks";
import { selectCurrentSession } from "../redux/slices/browserSlice";
import { IGenome } from "wuepgg3-track";
import useGenome from "./useGenome";
import { siteCatalog } from "../genomeCatalog";

export default function useCurrentGenome(): IGenome | null {
  const session = useAppSelector(selectCurrentSession);
  const genomeId = session?.genomeId;

  const { genome } = useGenome(genomeId ?? "", session?.customGenome ?? false, siteCatalog);

  return genome;
}
