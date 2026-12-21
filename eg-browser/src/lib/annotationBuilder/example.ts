// A deliberately synthetic two-isoform gene on the user's own assembly.
// Keep the example small enough to see in the genome builder's opening view.
export function exampleAnnotation(chromosomes: { name: string; length: number }[]) {
  const sequence = chromosomes.find(c => c.length >= 1000 && !c.name.startsWith("#"));
  if (!sequence) return;
  const unit = Math.min(1000, Math.floor(sequence.length / 100));
  const rows: string[] = [];
  for (const [n, exons] of [[1, [[10, 20], [35, 47], [70, 85]]], [2, [[10, 20], [70, 85]]]] as const) {
    const attrs = 'gene_id "DEMO_G1"; transcript_id "DEMO_T' + n + '"; gene_name "DEMO1"; gene_type "protein_coding"; transcript_type "protein_coding";';
    let codingBases = 0;
    const row = (kind: string, start: number, end: number) => {
      const phase = kind === "CDS" ? (3 - codingBases % 3) % 3 : ".";
      if (kind === "CDS") codingBases += (end - start) * unit;
      rows.push([sequence.name, "Example", kind, start * unit + 1, end * unit, ".", "+", phase, attrs].join("\t"));
    };
    row("transcript", 10, 85);
    for (const [a, b] of exons) {
      row("exon", a, b);
      row("CDS", Math.max(a, 15), Math.min(b, 77));
    }
  }
  return new File([rows.join("\n") + "\n"], "Example genes.gtf", { type: "text/plain" });
}
