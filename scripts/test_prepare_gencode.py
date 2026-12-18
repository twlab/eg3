"""Run with python3 -m unittest test_prepare_gencode from the tools directory."""

import gzip
import json
from pathlib import Path
import tempfile
import unittest
from collections import Counter
from contextlib import redirect_stdout
from io import StringIO

import pysam
import prepare_gencode as converter


def annotation(gid, tid, start, name="Shared"):
    meta = f'gene_name "{name}"; gene_id "{gid}"; gene_type "lncRNA";'
    part = meta + f' transcript_id "{tid}"; transcript_type "lncRNA";'
    rows = [("gene", meta), ("transcript", part), ("exon", part)]
    return "".join(f"chr1\tfixture\t{feature}\t{start}\t{start+10}\t.\t-\t.\t{text}\n"
                   for feature, text in rows)


def xref(tid, text, symbol="Shared"):
    return "\t".join([tid, "", "", "", symbol, "", "", text, "", ""]) + "\n"


class DescriptionTests(unittest.TestCase):
    def test_distinct_genes_and_file_formats(self):
        with tempfile.TemporaryDirectory() as tmp, redirect_stdout(StringIO()):
            root = Path(tmp)
            gtf = root / "genes.gtf"
            gtf.write_text(annotation("G1.1", "TX1.1", 1) + annotation("G2.1", "TX2.1", 21)
                           + annotation("G3.1", "TX3.1", 51), encoding="utf-8")
            table = xref("TX1.1", 'Shared "alpha" (from HGNC Shared)') + xref(
                "TX2.1", "beta, transcript variant 2 (from RefSeq NM_1.1)") + xref(
                "TX3.2", "mismatched version") + xref("TX3.1", "wrong gene", "Another")
            converter.prepare(gtf)
            legacy = root / "genes.refbed.gz"
            self.assertIn(b"Gene ID:G1.1", gzip.decompress(legacy.read_bytes()))
            for gzip_mode in [True, False]:
                path = root / ("kgXref.txt.gz" if gzip_mode else "kgXref.txt")
                path.write_bytes(gzip.compress(table.encode()) if gzip_mode else table.encode())
                out = root / str(gzip_mode)
                converter.prepare(gtf, path, out)
                with pysam.TabixFile(str(out / legacy.name)) as tb:
                    rows = [json.loads(line.split("\t")[11]) for line in tb.fetch("chr1", 0, 70)]
                self.assertEqual([r["description"] for r in rows],
                                 ['Shared "alpha"', "beta", "Long noncoding RNA"])
                self.assertEqual([r["Ensembl gene"] for r in rows], ["G1.1", "G2.1", "G3.1"])
                self.assertEqual(rows[2]["Description source"], "GENCODE biotype")
                names = legacy.name + ".names.tsv.gz"
                self.assertEqual((root / names).read_bytes(), (out / names).read_bytes())
                with self.assertRaises(FileExistsError):
                    converter.prepare(gtf, path, out)
            path.write_text(xref("OTHER", "no match"))
            with self.assertRaisesRegex(ValueError, "no matching"):
                converter.prepare(gtf, path, root / "wrong")
            self.assertEqual(list((root / "wrong").iterdir()), [])

    def test_conflicts_and_priority(self):
        def describe(entries):
            txs = [converter.Transcript("chr1", 10, 20, "+",
                   {"gene_id": "G1", "transcript_id": t, "gene_name": "Shared"})
                   for t in entries]
            table = {k: ("Shared", converter.candidate(v, "Shared", k)) for k,v in entries.items()}
            converter.describe_gene(txs, table, Counter())
            return [json.loads(t.details)["description"] for t in txs]

        entries = {"TX1": "Alpha (from RefSeq A)", "TX2": "Beta (from RefSeq B)",
                   "TX3": "Shared (from geneSymbol)"}
        self.assertEqual(describe(entries), ["Alpha", "Beta", "No gene description available"])
        entries["TX4"] = "Shared gene (from HGNC Shared)"
        self.assertEqual(describe(entries), ["Shared gene"] * 4)
        self.assertEqual(converter.candidate("Shared (from HGNC Shared)", "Shared", "TX"), None)
        self.assertLessEqual(len(converter.shorten("UniProt", "long excerpt " * 120)), 200)


if __name__ == "__main__":
    unittest.main()
