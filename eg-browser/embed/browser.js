import { client } from "./client";
export { useSessionData } from "../src/lib/hooks/useSessionData";

export const GenomeHub = client(() => import("../src/App"));
