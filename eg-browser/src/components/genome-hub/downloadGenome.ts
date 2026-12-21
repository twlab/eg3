import type { IGenome } from "wuepgg3-track";

export function downloadGenome(genome: IGenome) {
  const file = new Blob([JSON.stringify(genome, null, 2) + "\n"], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = genome.id + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
