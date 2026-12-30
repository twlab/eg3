// Read the same frozen example pair in Vitest and Chrome. Only test copies
// are writable, so malformed-input cases cannot change the shared files.
import { copyFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

export const example = fileURLToPath(new URL(
  "../../../eg-browser/src/components/pangenome/example/micb-kir3dl1.gbz.db", import.meta.url));
export const originalIndex = fileURLToPath(new URL("format1.pathindex.db", import.meta.url));
export const compactIndex = fileURLToPath(new URL("format2.pathindex.db", import.meta.url));

// Simulate the original embedded layout with already computed format 1
// positions. No path walks, index generation or external tools are needed.
export function copyEmbeddedExample(target) {
  copyFileSync(example, target);
  const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
  const db = new DatabaseSync(target);
  try {
    db.prepare("ATTACH DATABASE ? AS fixture").run(originalIndex);
    db.exec(`
      ALTER TABLE Nodes ADD COLUMN path_handles BLOB;
      UPDATE Nodes SET path_handles = a.path_handles
        FROM fixture.eg3_anchors AS a WHERE Nodes.handle = a.handle;
      CREATE TABLE eg3_path_lengths AS SELECT * FROM fixture.eg3_path_lengths;
      CREATE UNIQUE INDEX by_path ON eg3_path_lengths(path_handle);
      CREATE INDEX eg3_path_lookup ON Paths(sample, haplotype, contig, fragment, is_indexed);
    `);
  } finally {
    db.close();
  }
}
