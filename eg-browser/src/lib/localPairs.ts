type LocalPair = [File, File] | [File, File, File];

// Keep the data file first even when a file picker lists its index first.
// Match only a suffix, since ".tbi" can also occur inside the data filename.
export function localPairs(files: File[], indexSuffix: string, refBed = false): LocalPair[] {
  const byName = new Map(files.map(file => [file.name, file]));
  // A duplicate name from a different directory could pair the wrong indexes.
  if (refBed && byName.size !== files.length) return [];
  const pairs: LocalPair[] = [];
  for (const file of files) {
    const index = byName.get(file.name + indexSuffix);
    if (!index) continue;
    const names = refBed ? byName.get(file.name + ".names.tsv.gz") : undefined;
    pairs.push(names ? [file, index, names] : [file, index]);
  }
  return pairs;
}
