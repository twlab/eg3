#!/usr/bin/env python3
"""Validate and package an existing refBed with Tabix, EG3 search and a release manifest."""

import argparse
from collections import Counter
from contextlib import redirect_stdout
import gzip
import hashlib
import io
from itertools import zip_longest
import json
import os
from pathlib import Path
import sys
import tempfile
import zlib

try:
    import pysam
except ImportError:
    raise SystemExit("Install pysam in this Python environment before running this script.")

if __package__:
    from . import build_refbed_index
else:
    import build_refbed_index


def fingerprint(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return {"file": path.name, "bytes": path.stat().st_size, "sha256": digest.hexdigest()}


def chromosome_lengths(path):
    entries = json.loads(path.read_text(encoding="utf-8"))
    if not entries or not isinstance(entries, list):
        raise ValueError("expected a non-empty chromosomes.json array")
    lengths = {}
    for row in entries:
        if not isinstance(row, dict):
            raise ValueError("expected chromosome objects with name and length")
        chrom, size = row.get("name"), row.get("length")
        if not isinstance(chrom, str) or not chrom or chrom in lengths or type(size) is not int or size < 1:
            raise ValueError(f"invalid or duplicate chromosome entry: {row}")
        lengths[chrom] = size
    return lengths


def coordinate(value):
    if not value.isascii() or not value.isdecimal():
        raise ValueError("expected a non-negative integer")
    return int(value)


def bounds(line, number, lengths):
    fields = line.split("\t")
    if len(fields) not in (11, 12):
        raise ValueError(f"line {number} requires 11 or 12 refBed columns")
    chrom = fields[0]
    try:
        start, end, cds_start, cds_end = map(coordinate, fields[1:5])
        starts, ends = (list(map(coordinate, x.removesuffix(",").split(","))) for x in fields[9:11])
    except ValueError:
        raise ValueError(f"line {number} has invalid transcript, CDS or exon coordinates") from None
    if not 0 <= start < end or (chrom in lengths and end > lengths[chrom]):
        raise ValueError(f"line {number} has invalid bounds on {chrom}")
    # Older noncoding annotations may place both CDS coordinates at zero.
    if (cds_start, cds_end) != (0, 0) and not start <= cds_start <= cds_end <= end:
        raise ValueError(f"line {number} has invalid CDS bounds")
    if len(starts) != len(ends):
        raise ValueError(f"line {number} has unequal exon counts")
    # Some legacy minus-strand files list exons in transcript order. Walk
    # those pairs backwards for validation only, preserving the original row.
    if fields[5] == "-" and starts[0] > starts[-1]:
        starts.reverse()
        ends.reverse()
    previous = start
    for left, right in zip(starts, ends):
        if not previous <= left < right <= end:
            raise ValueError(f"line {number} has invalid or overlapping exons")
        previous = right
    return chrom, start, end


def index_rows(source, bed, lengths, *, rename_contig=None):
    if rename_contig is not None:
        old, _, new = rename_contig.partition("=")
        if old == new or any(not name or not name.isprintable() or name.startswith("#")
                             or "=" in name or any(ch.isspace() for ch in name)
                             for name in (old, new)):
            raise ValueError("expected OLD=NEW with two distinct contig names")
        if old in lengths or new not in lengths:
            raise ValueError("chromosomes.json must include NEW and exclude OLD")
    rows, counts, skipped = [], Counter(), 0
    with source.open("rb") as stream:
        opener = gzip.open if stream.read(2) == b"\x1f\x8b" else open
    with opener(source, "rt", encoding="utf-8") as stream:
        for number, line in enumerate(stream, 1):
            if line.startswith("#") or not line.strip():
                skipped += 1
                continue
            text = line.rstrip("\r\n")
            if rename_contig is not None:
                # Match only column one and validate bounds against the destination.
                if text.startswith(new + "\t"):
                    raise ValueError(f"line {number} already uses target contig {new}")
                if text.startswith(old + "\t"):
                    text = new + text[len(old):]
            chrom, start, end = bounds(text, number, lengths)
            counts[chrom] += 1
            rows.append((chrom, start, end, text))
    if not rows:
        raise ValueError("no refBed records found")
    if rename_contig is not None and not counts[new]:
        raise ValueError(f"source contig {old} is absent from the input")
    rows.sort(key=lambda row: row[:3])
    # Preserve trailing empty columns, duplicate records and descriptions.
    with pysam.BGZFile(str(bed), "wb") as bgzf:
        for row in rows:
            bgzf.write((row[3] + "\n").encode("utf-8"))
    csi = any(row[2] > 2**29 for row in rows)
    index = Path(str(bed) + (".csi" if csi else ".tbi"))
    pysam.tabix_index(str(bed), preset="bed", csi=csi)
    with pysam.TabixFile(str(bed), index=str(index), encoding="utf-8") as tabix:
        readback = (line for chrom in tabix.contigs for line in tabix.fetch(chrom))
        if any(a != b for a, b in zip_longest((r[3] for r in rows), readback)):
            raise ValueError("Tabix readback differs from input records")
    report = {
        "rows": len(rows), "skippedLines": skipped, "rowsByContig": counts,
        "unmatchedContigs": {name: count for name, count in counts.items() if name not in lengths},
    }
    if rename_contig is not None:
        report["contigRename"] = {"from": old, "to": new, "rows": counts[new]}
    return index, report


def prepare(source, output, chromosomes, *, catalog_search_only=False, rename_contig=None):
    if not output.name.endswith(".refbed.gz"):
        raise ValueError("output must end with .refbed.gz")
    for suffix in ("", ".tbi", ".csi", ".names.tsv.gz", ".manifest.json"):
        path = Path(str(output) + suffix)
        if path.exists() or path.is_symlink():
            raise FileExistsError(f"{path} already exists. Use a new release name or directory.")
    lengths = chromosome_lengths(chromosomes)
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        bed = Path(tmp) / output.name
        index, report = index_rows(source, bed, lengths, rename_contig=rename_contig)
        names = Path(str(bed) + ".names.tsv.gz")
        with redirect_stdout(io.StringIO()):
            search_rows = build_refbed_index.build(
                bed, names, search_chromosomes=lengths.keys() if catalog_search_only else None
            )
        if catalog_search_only:
            report.update(searchScope="catalog", searchRows=search_rows)
        with gzip.open(names, "rb") as stream:
            report["loci"] = sum(1 for _ in stream)
        report.update(source=fingerprint(source), chromosomes=fingerprint(chromosomes),
                      artifacts=[fingerprint(p) for p in (bed, index, names)])
        manifest = Path(str(bed) + ".manifest.json")
        manifest.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        # Publish the manifest last. Never replace an existing release.
        linked = []
        try:
            for src in (bed, index, names, manifest):
                dest = output.parent / src.name
                os.link(src, dest)
                linked.append((src, dest))
        except OSError:
            for src, dest in linked:
                if dest.exists() and src.samefile(dest):
                    dest.unlink()
            raise
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="input refBed, optionally gzip or BGZF compressed")
    parser.add_argument("output", type=Path, help="new .refbed.gz path")
    parser.add_argument("--chromosomes", type=Path, required=True, help="assembly chromosomes.json")
    parser.add_argument("--rename-contig", metavar="OLD=NEW", action="append",
                        help="rename one exact input contig to a catalog name before validation and indexing")
    parser.add_argument("--catalog-search-only", action="store_true",
                        help="index names only for exact chromosome names in chromosomes.json, "
                             "keeping every row in the refBed and Tabix files")
    args = parser.parse_args()
    if args.rename_contig and len(args.rename_contig) > 1:
        parser.error("--rename-contig can be specified only once")
    try:
        report = prepare(args.source, args.output, args.chromosomes, catalog_search_only=args.catalog_search_only,
                         rename_contig=args.rename_contig[0] if args.rename_contig else None)
    except (OSError, EOFError, ValueError, zlib.error) as error:
        parser.error(str(error))
    if report["unmatchedContigs"]:
        print("Warning: retained rows on unknown contigs. Review unmatchedContigs before publication.",
              file=sys.stderr)
    if args.catalog_search_only:
        print(f"Catalog search covers {report['searchRows']} of {report['rows']} rows.")
    print(f"{report['rows']} rows, {report['loci']} loci. See {args.output}.manifest.json")
