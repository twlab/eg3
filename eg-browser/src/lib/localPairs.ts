// Keep the data file first even when a file picker lists its index first.
// Match only a suffix, since ".tbi" can also occur inside the data filename.
export function localPairs(files: File[], indexSuffix: string): [File, File][] {
  const indexes = new Map(
    files.filter(file => file.name.endsWith(indexSuffix)).map(file => [file.name, file]),
  );
  const pairs: [File, File][] = [];
  for (const file of files) {
    const index = indexes.get(file.name + indexSuffix);
    if (index) pairs.push([file, index]);
  }
  return pairs;
}
