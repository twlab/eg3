export function fileSize(bytes: number) {
  if (bytes < 1024) return bytes + " bytes";
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KiB";
  if (bytes < 1073741824) return (bytes / 1048576).toFixed(2) + " MiB";
  return (bytes / 1073741824).toFixed(2) + " GiB";
}
