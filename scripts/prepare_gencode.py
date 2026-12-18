#!/usr/bin/env python3
"""Convert a grouped GENCODE annotation.gtf[.gz] into three EG3 refBed files."""

import argparse
import contextlib
from collections import Counter, defaultdict
import gzip
import json
import io
import os
from pathlib import Path
import re
import tempfile
import zlib

try:
    import pysam
except ImportError:
    raise SystemExit("Install pysam in this Python environment before running this script.")

import build_refbed_index


# GENCODE uses quoted values, including names with spaces. Select attributes
# by key, independent of order, repeated tags, and optional attributes.
ATTR = re.compile(
    r'(?:^|;)\s*(gene_id|gene_name|gene_type|transcript_id|transcript_type)'
    r'\s+(?:"([^"]*)"|([^;\s]+))'
)
TX = re.compile(r'(?:^|;)\s*transcript_id\s+(?:"([^"]+)"|([^;\s]+))')


def attrs(text):
    return {k: quoted or plain for k, quoted, plain in ATTR.findall(text)}


def category(biotype):
    """Use the legacy gene-level color classes. CDS geometry is transcript-specific."""
    if biotype in {"protein_coding", "polymorphic_pseudogene"} or re.fullmatch(
        r"(IG|TR)_(C|D|J|LV|V)_gene", biotype
    ):
        return "coding"
    if "pseudogene" in biotype:
        return "pseudo"
    if biotype == "TEC":
        return "problem"
    if biotype.lower().endswith("rna") or biotype in {
        "antisense", "processed_transcript", "sense_intronic",
        "sense_overlapping", "non_coding", "ribozyme", "vault_RNA"
    }:
        return "nonCoding"
    return "other"



# hg38 kgXref contains one row per UCSC Known Genes transcript. Some
# descriptions merely repeat the gene symbol. Others describe a single
# transcript variant. Only propagate unambiguous information within a gene.
PROVIDERS = ("HGNC", "RefSeq", "UniProt", "UCSC")
PROVENANCE = re.compile(r" \(from (HGNC|RefSeq|UniProt|geneSymbol)(?: [^)]*)?\)$")
LABELS = {
    "protein_coding": "Protein-coding gene",
    "lncRNA": "Long noncoding RNA",
    "miRNA": "MicroRNA",
    "snRNA": "Small nuclear RNA",
    "snoRNA": "Small nucleolar RNA",
    "scaRNA": "Small Cajal body-specific RNA",
    "rRNA": "Ribosomal RNA",
    "misc_RNA": "Miscellaneous RNA",
    "TEC": "Transcript to be experimentally confirmed",
    "unknown": "No gene description available",
}


def candidate(value, symbol, tid):
    text = " ".join(value.split())
    match = PROVENANCE.search(text)
    provider = match[1] if match else "UCSC"
    if match:
        text = text[:match.start()].strip()
    if provider == "geneSymbol":
        return None
    if provider == "RefSeq":
        text = re.split(r", transcript variant\b", text, 1)[0].strip()
    if text.casefold() in {"", ".", "-", "n/a", r"\n", symbol.casefold(), tid.casefold()}:
        return None
    return provider, text


def read_xref(path):
    entries = {}
    with path.open("rb") as stream:
        opener = gzip.open if stream.read(2) == b"\x1f\x8b" else open
    with opener(path, "rt", encoding="utf-8") as stream:
        for number, line in enumerate(stream, 1):
            if not line.strip() or line.startswith("#"):
                continue
            fields = line.rstrip("\r\n").split("\t")
            if len(fields) < 8 or not fields[0]:
                raise ValueError(f"{path.name} line {number} requires kgXref tab-separated columns")
            tid, symbol = fields[0], fields[4]
            if tid == "kgID" and symbol == "geneSymbol":
                continue
            entry = (symbol, candidate(fields[7], symbol, tid))
            # Conflicting repeated keys must never become last-row-wins matches.
            if tid in entries and entries[tid] != entry:
                entries[tid] = None
            else:
                entries[tid] = entry
    if not entries:
        raise ValueError(f"empty kgXref input: {path}")
    return entries


def shorten(provider, text):
    if provider == "UniProt":
        sentence = re.split(r"(?<=[.!?]) (?=[A-Z])", text, 1)[0]
        if len(sentence) >= 24:
            text = sentence
    if len(text) > 200:
        excerpt = text[:199].rsplit(" ", 1)[0].rstrip(" ,;:")
        text = excerpt + "…"
    return text


def describe_gene(transcripts, xref, counts):
    # Each key keeps both the GENCODE gene version and any PAR suffix.
    # A shared symbol alone is never evidence of shared identity.
    by_gene = defaultdict(lambda: defaultdict(set))
    own = {}
    for tx in transcripts:
        entry = xref.get(tx.tid)
        if not entry or entry[0] != tx.name:
            continue
        counts["matched"] += 1
        if entry[1]:
            provider, text = entry[1]
            by_gene[tx.gid][provider].add(text)
            own[tx.tid] = entry[1]

    for tx in transcripts:
        for provider in PROVIDERS:
            values = by_gene[tx.gid].get(provider)
            if not values:
                continue
            if len(values) == 1:
                text = next(iter(values))
            elif tx.tid in own and own[tx.tid][0] == provider:
                text = own[tx.tid][1]
            else:
                continue
            description = shorten(provider, text)
            source = provider + " via UCSC kgXref" if provider != "UCSC" else "UCSC kgXref"
            break
        else:
            description = LABELS.get(tx.gene_type, tx.gene_type.replace("_", " "))
            source = "GENCODE biotype"
        counts[source] += 1
        # Escape Unicode in JSON for Tabix readers using the default ASCII codec.
        tx.details = json.dumps({
            "description": description,
            "Description source": source,
            "Ensembl gene": tx.gid,
            "Gene type": tx.gene_type,
            "Transcript type": tx.tx_type,
        }, ensure_ascii=True, separators=(",", ":"))


class Transcript:
    def __init__(self, chrom, start, end, strand, metadata):
        self.chrom, self.start, self.end, self.strand = chrom, start, end, strand
        self.gid, self.tid = metadata["gene_id"], metadata["transcript_id"]
        self.name = metadata.get("gene_name") or self.gid
        self.gene_type = metadata.get("gene_type") or "unknown"
        self.tx_type = metadata.get("transcript_type") or "unknown"
        self.details = f"Gene ID:{self.gid} Gene Type:{self.gene_type} Transcript Type:{self.tx_type}"
        self.exons = set()
        self.coding = []
        self.has_cds = False

    def add(self, chrom, start, end, strand, feature):
        if (chrom != self.chrom or strand != self.strand
                or start < self.start or end > self.end):
            raise ValueError(f"{feature} falls outside transcript {self.tid}")
        if feature == "exon":
            self.exons.add((start, end))
        else:
            # GTF CDS features normally exclude the stop codon. On the
            # minus strand, including it can lower the genomic CDS start.
            self.coding.append((start, end))
            if feature == "CDS":
                self.has_cds = True

    def row(self):
        if not self.exons:
            raise ValueError(f"transcript {self.tid} has no exons")
        exons = sorted(self.exons)
        if self.has_cds:
            left = min(a for a, _ in self.coding)
            right = max(b for _, b in self.coding)
        else:
            left = right = self.start
        fields = [
            self.chrom, self.start, self.end, left, right, self.strand,
            self.name, self.tid, category(self.gene_type),
            ",".join(str(a) for a, _ in exons),
            ",".join(str(b) for _, b in exons),
            self.details,
        ]
        line = ("\t".join(map(str, fields)) + "\n").encode("utf-8")
        return self.chrom, self.start, self.end, line


def records(stream, xref=None, counts=None):
    if counts is None:
        counts = Counter()

    def flush():
        if xref is not None:
            describe_gene(active.values(), xref, counts)
        for tx in active.values():
            yield tx.row()

    # Official GENCODE files group transcripts under a gene and put the
    # transcript feature before its parts. Retain only the current gene's
    # exon objects, then sort the completed refBed rows by genomic position.
    gene, active = {}, {}
    for number, line in enumerate(stream, 1):
        if line.startswith("#") or not line.strip():
            continue
        fields = line.rstrip("\r\n").split("\t")
        if len(fields) != 9:
            raise ValueError(f"line {number} requires 9 tab-separated GTF columns")
        chrom, _, feature, start, end, _, strand, _, text = fields
        if feature == "gene":
            yield from flush()
            active.clear()
            gene = attrs(text)
            continue
        if feature not in ("transcript", "exon", "CDS", "stop_codon"):
            continue
        # GTF is 1-based inclusive. BED is 0-based, end-exclusive.
        try:
            start, end = int(start) - 1, int(end)
        except ValueError:
            raise ValueError(f"line {number} has invalid coordinates") from None
        if not chrom or strand not in ("+", "-", ".") or not 0 <= start < end:
            raise ValueError(f"line {number} has invalid chromosome, strand or bounds")
        if feature == "transcript":
            data = attrs(text)
            if gene.get("gene_id") and data.get("gene_id", gene["gene_id"]) != gene["gene_id"]:
                raise ValueError(f"line {number} is outside its gene block")
            data = {**gene, **data}
            tid = data.get("transcript_id")
            if not tid or not data.get("gene_id"):
                raise ValueError(f"line {number} needs gene_id and transcript_id")
            if tid in active:
                raise ValueError(f"line {number} repeats transcript {tid} in one gene")
            active[tid] = Transcript(chrom, start, end, strand, data)
        else:
            m = TX.search(text)
            tid = (m[1] or m[2]) if m else None
            if tid not in active:
                raise ValueError(
                    f"line {number} needs an earlier transcript record in this gene. "
                    "Use the original GENCODE GTF before sorting."
                )
            active[tid].add(chrom, start, end, strand, feature)
    yield from flush()


def write_refbed(source, target, xref_path=None):
    counts = Counter()
    xref = read_xref(xref_path) if xref_path else None
    opener = gzip.open if source.name.lower().endswith(".gz") else open
    with opener(source, "rt", encoding="utf-8") as stream:
        rows = sorted(records(stream, xref, counts))
    if xref is not None:
        if not counts["matched"]:
            raise ValueError("no matching transcript IDs and symbols. Check the kgXref assembly and release.")
        print(f"Matched {counts.pop('matched'):,} of {len(rows):,} transcripts by exact ID and symbol")
        for source_name, count in sorted(counts.items()):
            print(f"  {source_name}: {count:,} transcripts")
    if not rows:
        raise ValueError("no transcripts found")
    with pysam.BGZFile(str(target), "wb") as bgzf:
        for _, _, _, line in rows:
            bgzf.write(line)
    return len(rows)


def prepare(source, xref_path=None, directory=None):
    stem = re.sub(r"(?i)\.gtf(?:\.gz)?$", "", source.name)
    if not stem or stem == source.name:
        raise ValueError("expected a .gtf or .gtf.gz filename")
    directory = directory or source.parent
    directory.mkdir(parents=True, exist_ok=True)
    files = [directory / (stem + ".refbed.gz" + suffix)
             for suffix in ("", ".tbi", ".names.tsv.gz")]
    for path in files:
        if path.exists() or path.is_symlink():
            raise FileExistsError(f"{path} already exists. Use a new directory or release name.")
    with tempfile.TemporaryDirectory(dir=directory) as tmp:
        bed, tbi, names = [Path(tmp) / p.name for p in files]
        print("Reading GENCODE and sorting transcripts…", flush=True)
        count = write_refbed(source, bed, xref_path)
        print(f"Indexing {count:,} transcripts with Tabix and EG3…", flush=True)
        pysam.tabix_index(str(bed), preset="bed")
        with contextlib.redirect_stdout(io.StringIO()):
            build_refbed_index.build(bed, names)
        # All three outputs are complete before any is published. Hard links
        # on the same filesystem ensure an existing file is never replaced.
        published = []
        try:
            for src, dst in zip((bed, tbi, names), files):
                os.link(src, dst)
                published.append((src, dst))
        except OSError:
            for src, dst in published:
                if dst.exists() and src.samefile(dst):
                    dst.unlink()
            raise
    for path in files:
        print(path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("gtf", type=Path, help="Unmodified GENCODE .gtf or .gtf.gz file")
    parser.add_argument("--kgxref", type=Path, help="UCSC kgXref.txt or kgXref.txt.gz for this assembly")
    parser.add_argument("--output-dir", type=Path, help="write all three files here instead of next to the GTF")
    args = parser.parse_args()
    try:
        prepare(args.gtf, args.kgxref, args.output_dir)
    except (OSError, EOFError, ValueError, zlib.error) as error:
        parser.error(str(error))
