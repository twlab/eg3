"""Run with python3 -m unittest scripts.test_build_refbed_index."""

import gzip
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

BUILDER = Path(__file__).with_name("build_refbed_index.py")


def refbed(start, end, symbol, transcript, description=None, chrom="chr1", strand="+"):
    fields = [chrom, start, end, start, end, strand, symbol, transcript, "coding", start, end]
    if description is not None:
        fields.append(description)
    return "\t".join(map(str, fields)) + "\n"


class BuildIndexTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.source = Path(temp.name) / "genes.refbed.gz"
        self.default = Path(str(self.source) + ".names.tsv.gz")

    def build(self, *args, error=None):
        result = subprocess.run(
            [sys.executable, BUILDER, self.source, *args], capture_output=True, text=True
        )
        if error:
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(error, result.stderr)
            self.assertNotIn("Traceback", result.stderr)
        else:
            self.assertEqual(result.returncode, 0, result.stderr)

    def test_groups_only_overlapping_intervals_with_the_same_identity(self):
        rows = [
            refbed(0, 15, "A", "TX.2", "Gene ID:G1 type:example"),
            refbed(5, 9, "A", "TX.2", "Gene ID:G1"),
            refbed(14, 20, "A", "TX.1", '{"Ensembl gene":"G1"}'),
            refbed(20, 23, "A", "TX.2", "Gene ID:G1"),
            refbed(5, 8, "A", "TX.3", "Gene ID:G2"),
            refbed(5, 8, "A", "TX.4", "Gene ID:G1", strand="-"),
            refbed(2, 8, "A", "TX.3", "Gene ID:G2", chrom="chr2"),
        ]
        self.source.write_text("".join(rows))
        self.build()
        self.assertEqual(gzip.decompress(self.default.read_bytes()).decode(), (
            "A\tchr1\t0\t20\t+\tG1\tTX.1,TX.2\n"
            "A\tchr1\t5\t8\t+\tG2\tTX.3\n"
            "A\tchr1\t5\t8\t-\tG1\tTX.4\n"
            "A\tchr1\t20\t23\t+\tG1\tTX.2\n"
            "A\tchr2\t2\t8\t+\tG2\tTX.3\n"
        ))
        # BGZF, like concatenated gzip members, must be read through to the end.
        self.source.write_bytes(b"".join(gzip.compress(r.encode()) for r in reversed(rows)))
        other = self.source.with_name("alternative.gz")
        self.build(other)
        self.assertEqual(self.default.read_bytes(), other.read_bytes())

    def test_preserves_punctuation_and_records_without_identifiers(self):
        self.source.write_text(
            "# Comment\n\n"
            + refbed(0, 2, "RP23-109H7.1", "", "Notes Gene ID:fake")
            + refbed(2, 5, "HLA-DRA", ".", strand=".")
            + refbed(3, 6, "HLA-DRA", "NM_001.1", "{free text}", strand=".")
        )
        self.build()
        self.assertEqual(gzip.decompress(self.default.read_bytes()).decode(), (
            "HLA-DRA\tchr1\t2\t6\t.\t\tNM_001.1\n"
            "RP23-109H7.1\tchr1\t0\t2\t+\t\t\n"
        ))

    def test_mane_aliases_stay_with_their_locus(self):
        self.source.write_text(
            refbed(1, 8, "X", "NM_1.1", '{"maneStat":"MANE Select","Ensembl gene":"G1",'
                   '"Ensembl id":"ENST1.1","NCBI gene":"GeneID:123","NCBI id":"NM_1.1",'
                   '"NCBI protein":"NP_1.2","Ensembl protein":"ENSP1.3","description":"unrelated"}')
            + refbed(2, 7, "X", "NM_2.1", '{"maneStat":"MANE Plus Clinical","Ensembl gene":"G1",'
                     '"Ensembl id":"ENST2.1","NCBI gene":"GeneID:123","NCBI protein":"-"}')
            + refbed(10, 15, "X", "NM_3.1", '{"Ensembl gene":"G1","Ensembl id":"other"}')
            + refbed(20, 25, "Y", "NM_4.1", '{"maneStat":"MANE Select","Ensembl id":"bad,ID",'
                     '"NCBI protein":"NP_12\\n34","NCBI gene":"unknown"}')
        )
        self.build()
        self.assertEqual(gzip.decompress(self.default.read_bytes()).decode(), (
            "X\tchr1\t1\t8\t+\tG1\t123,ENSP1.3,ENST1.1,ENST2.1,GeneID:123,NM_1.1,NM_2.1,NP_1.2\n"
            "X\tchr1\t10\t15\t+\tG1\tNM_3.1\n"
            "Y\tchr1\t20\t25\t+\t\tNM_4.1\n"
        ))

    def test_bad_input_never_clobbers_previous_index(self):
        self.default.write_bytes(b"old index")
        for row in [
            "short line\n", refbed(0, 0, "A", "a"), refbed(-1, 1, "A", "a"),
            refbed("abc", 1, "A", "a"), refbed(1, 2, "", "a"), refbed(1, 2, "A", "a,b"),
            refbed(1, 2, "A", "a", "Gene ID:G1,G2"),
            refbed(1, 2, "A", "a", '{"Ensembl gene":"G\\t1"}'),
        ]:
            with self.subTest(row=row):
                self.source.write_text(refbed(0, 1, "B", "b") + row)
                self.build(error="line 2")
                self.assertEqual(self.default.read_bytes(), b"old index")
        self.source.write_text(refbed(0, 1, "A" * 1025, "tx"))
        self.build(error="oversized index entry")
        self.assertEqual(self.default.read_bytes(), b"old index")
        self.source.write_text("# no data\n")
        self.build(error="no refBed records")
        valid = refbed(0, 1, "A", "a")
        self.source.write_text(valid)
        self.build(self.source, error="cannot be the input")
        self.assertEqual(self.source.read_text(), valid)


if __name__ == "__main__":
    unittest.main()
