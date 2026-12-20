// The historical gene service uses a different database ID for this assembly.
// Never change catalog IDs, persisted sessions or file-backed track selection.
export function referenceGenome(assembly: string) {
  return assembly === "Creinhardtii5.6" ? "Creinhardtii506" : assembly;
}
