"""Run with python3 -m unittest scripts.test_prepare_refbed_release after installing pysam."""

import gzip
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import pysam


BUILDER = Path(__file__).with_name("prepare_refbed_release.py")
CODING = 'chr1\t7\t20\t7\t17\t-\tA\tTX1\tcoding\t7,15,\t10,20,\t{"Ensembl gene": "G1", "description": "α"}'
NONCODING = "chr1\t1\t5\t0\t0\t+\tB\tTX2\t\t1\t5\t"


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.source = root / "gene_load"
        self.chromosomes = root / "chromosomes.json"
        self.chromosomes.write_text('[{"name":"chr1","length":600000000}]')
        self.output = root / "release" / "example.refbed.gz"

    def build(self, output=None, error=None, *, catalog_search_only=False, renames=()):
        result = subprocess.run([
            sys.executable, "-B", BUILDER, self.source, output or self.output,
            "--chromosomes", self.chromosomes,
            *(["--catalog-search-only"] if catalog_search_only else []),
            *(f"--rename-contig={value}" for value in renames),
        ], capture_output=True, text=True)
        if error:
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(error, result.stderr)
            self.assertNotIn("Traceback", result.stderr)
        else:
            self.assertEqual(result.returncode, 0, result.stderr)
        return result.stderr

    def test_preserves_rows_and_reports_unknown_contigs(self):
        extra = NONCODING.replace("chr1", "chrUn")
        text = "\r\n".join(["# Header", "", extra, CODING, NONCODING, CODING])
        self.source.write_bytes(gzip.compress(text.encode()))
        self.assertIn("unmatchedContigs", self.build())
        expected = [NONCODING, CODING, CODING, extra]
        self.assertEqual(gzip.decompress(self.output.read_bytes()).decode().splitlines(), expected)
        with pysam.TabixFile(str(self.output), encoding="utf-8") as t:
            self.assertEqual(list(t.fetch("chr1", 7, 8)), [CODING, CODING])
            self.assertEqual(list(t.fetch("chrUn")), [extra])
        with gzip.open(str(self.output) + ".names.tsv.gz", "rt") as index:
            self.assertEqual(index.read().splitlines(), [
                "A\tchr1\t7\t20\t-\tG1\tTX1", "B\tchr1\t1\t5\t+\t\tTX2", "B\tchrUn\t1\t5\t+\t\tTX2",
            ])
        report = json.loads(Path(str(self.output) + ".manifest.json").read_text())
        self.assertEqual((report["rows"], report["loci"], report["skippedLines"]), (4, 3, 2))
        self.assertEqual(report["rowsByContig"], {"chr1": 3, "chrUn": 1})
        self.assertEqual(report["unmatchedContigs"], {"chrUn": 1})
        self.assertNotIn("searchScope", report)
        self.assertNotIn("searchRows", report)
        self.assertNotIn("contigRename", report)
        self.assertEqual(len(report["artifacts"]), 3)
        for item in [report["source"], report["chromosomes"], *report["artifacts"]]:
            data = next(self.source.parent.rglob(item["file"])).read_bytes()
            self.assertEqual(item["bytes"], len(data))
            self.assertEqual(item["sha256"], hashlib.sha256(data).hexdigest())
        copy = self.output.parent.parent / "copy" / self.output.name
        self.build(output=copy)
        for path in self.output.parent.iterdir():
            self.assertEqual(path.read_bytes(), (copy.parent / path.name).read_bytes())

    def test_catalog_search_keeps_all_tabix_rows_and_indexes_exact_contig_names(self):
        extra = NONCODING.replace("chr1", "chrUn")
        alias = NONCODING.replace("chr1", "1")
        self.source.write_text("\n".join([extra, CODING, alias, CODING]))
        self.assertIn("unmatchedContigs", self.build(catalog_search_only=True))
        with pysam.TabixFile(str(self.output), encoding="utf-8") as tabix:
            self.assertEqual(list(tabix.fetch("1")), [alias])
            self.assertEqual(list(tabix.fetch("chr1")), [CODING, CODING])
            self.assertEqual(list(tabix.fetch("chrUn")), [extra])
        with gzip.open(str(self.output) + ".names.tsv.gz", "rt") as index:
            self.assertEqual(index.read(), "A\tchr1\t7\t20\t-\tG1\tTX1\n")
        report = json.loads(Path(str(self.output) + ".manifest.json").read_text())
        self.assertEqual((report["searchScope"], report["searchRows"]), ("catalog", 2))
        self.assertEqual((report["rows"], report["loci"]), (4, 1))
        self.assertEqual(report["unmatchedContigs"], {"1": 1, "chrUn": 1})

    def test_catalog_search_rejects_empty_index_and_invalid_off_catalog_rows(self):
        extra = NONCODING.replace("chr1", "chrUn")
        self.source.write_text(extra)
        self.build(error="no refBed records match", catalog_search_only=True)
        self.assertFalse(list(self.output.parent.iterdir()))
        self.source.write_text(CODING + "\n" + extra.replace("TX2", "TX,2"))
        self.build(error="comma", catalog_search_only=True)
        self.assertFalse(list(self.output.parent.iterdir()))

    def test_contig_rename_updates_both_indexes_and_keeps_input_hash(self):
        self.chromosomes.write_text('[{"name":"chrM","length":20}]')
        old = CODING.replace("chr1", "chrMT").replace("α", "α chrMT")
        extra = NONCODING.replace("chr1", "chrMT_alt")
        self.source.write_text("\n".join([extra, old, old]))
        digest = hashlib.sha256(self.source.read_bytes()).hexdigest()
        self.build(renames=["chrMT=chrM"], catalog_search_only=True)
        with pysam.TabixFile(str(self.output), encoding="utf-8") as tabix:
            self.assertEqual(tabix.contigs, ["chrM", "chrMT_alt"])
            self.assertEqual(list(tabix.fetch("chrM")), [old.replace("chrMT", "chrM", 1)] * 2)
            self.assertEqual(list(tabix.fetch("chrMT_alt")), [extra])
        with gzip.open(str(self.output) + ".names.tsv.gz", "rt") as index:
            self.assertEqual(index.read(), "A\tchrM\t7\t20\t-\tG1\tTX1\n")
        report = json.loads(Path(str(self.output) + ".manifest.json").read_text())
        self.assertEqual(report["source"]["sha256"], digest)
        self.assertEqual(report["contigRename"], {"from": "chrMT", "to": "chrM", "rows": 2})
        self.assertEqual(report["rowsByContig"], {"chrM": 2, "chrMT_alt": 1})
        self.assertEqual(report["unmatchedContigs"], {"chrMT_alt": 1})
        self.assertEqual(report["searchRows"], 2)

    def test_rename_rejects_ambiguous_or_invalid_names(self):
        self.source.write_text(CODING)
        for value in ["", "1", "1=", "=chr1", "1=1", "1=chr1=x", "1 2=chr1", "#1=chr1", "1=chr1\t"]:
            with self.subTest(value=value):
                self.build(renames=[value], error="expected OLD=NEW")
        self.build(renames=["1=chr1", "2=chr2"], error="only once")
        self.build(renames=["1=chr2"], error="chromosomes.json")
        self.chromosomes.write_text('[{"name":"chr1","length":20},{"name":"1","length":20}]')
        self.build(renames=["1=chr1"], error="chromosomes.json")

    def test_rename_requires_exact_source_no_collision_and_valid_target_bounds(self):
        self.chromosomes.write_text('[{"name":"chr1","length":19}]')
        alias = NONCODING.replace("chr1", "1")
        for text, message in [
            (alias + "\n" + NONCODING, "already uses target"),
            (NONCODING + "\n" + alias, "already uses target"),
            (NONCODING.replace("chr1", "10"), "absent"),
            (CODING.replace("chr1", "1"), "invalid bounds on chr1"),
        ]:
            with self.subTest(text=text):
                self.source.write_text(text)
                self.build(renames=["1=chr1"], error=message)
                self.assertFalse(list(self.output.parent.iterdir()))

    def test_negative_strand_transcript_order_round_trips(self):
        descending = CODING.replace("7,15,\t10,20,", "17,13,7,\t20,15,10,")
        self.source.write_text(descending + "\n")
        self.build()
        with pysam.TabixFile(str(self.output), encoding="utf-8") as tabix:
            self.assertEqual(list(tabix.fetch("chr1", 7, 20)), [descending])
        with gzip.open(str(self.output) + ".names.tsv.gz", "rt") as index:
            self.assertEqual(index.read(), "A\tchr1\t7\t20\t-\tG1\tTX1\n")

    def test_rejects_invalid_exon_order_and_pairs(self):
        for strand, starts, ends in [
            ("+", "17,13,7", "20,15,10"),
            (".", "17,13,7", "20,15,10"),
            ("-", "17,7,13", "20,10,15"),
            ("-", "17,13,7", "20,18,10"),
            ("-", "17,13,7", "20,12,10"),
            ("-", "17,13,7", "20,15"),
        ]:
            with self.subTest(strand=strand, starts=starts, ends=ends):
                row = CODING.replace("\t-\t", f"\t{strand}\t")
                self.source.write_text(row.replace("7,15,\t10,20,", f"{starts}\t{ends}"))
                self.build(error="exon")
                self.assertFalse(list(self.output.parent.iterdir()))

    def test_index_boundary_and_no_overwrite(self):
        for end, suffix in [(2**29, ".tbi"), (2**29 + 1, ".csi")]:
            output = self.output.parent / f"{end}.refbed.gz"
            row = f"chr1\t{end-1}\t{end}\t0\t0\t+\tA\tTX\t\t{end-1}\t{end}"
            self.source.write_text(row)
            self.build(output)
            other = ".tbi" if suffix == ".csi" else ".csi"
            self.assertFalse(Path(str(output) + other).exists())
            with pysam.TabixFile(str(output), index=str(output) + suffix) as t:
                self.assertEqual(list(t.fetch("chr1", end-1, end)), [row])
            self.source.write_text(CODING)
            self.build(output, error="already exists")
            self.assertEqual(gzip.decompress(output.read_bytes()).decode().strip(), row)

    def test_bad_records_leave_no_outputs(self):
        for row, error in [
            (CODING.replace("7,15,", "7,9,"), "overlapping exons"),
            (CODING.replace("10,20,", "10,"), "unequal exon counts"),
            (CODING.replace("\t17\t", "\t22\t"), "CDS bounds"),
            (CODING.replace("\t20\t", "\t600000001\t"), "invalid bounds"),
            (CODING.replace("\tTX1\t", "\tTX,1\t"), "comma"),
            (CODING.replace("15,", "1_5,"), "exon coordinates"),
        ]:
            with self.subTest(error=error):
                self.source.write_text(row)
                self.build(error=error)
                self.assertFalse(list(self.output.parent.iterdir()))
        self.chromosomes.write_text('[{"name":"chr1","length":20},{"name":"chr1","length":30}]')
        self.build(error="duplicate chromosome")


if __name__ == "__main__":
    unittest.main()
