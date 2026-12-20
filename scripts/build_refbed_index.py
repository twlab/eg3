#!/usr/bin/env python3
"""Build a compressed EG3 gene search index from plain, gzip or BGZF refBed."""

import argparse
import gzip
import json
import re
import tempfile
import zlib
from collections import defaultdict
from pathlib import Path


def identifiers(description):
    """Keep the locus key in sync with refBed.ts. Extra IDs are search terms only."""
    match = re.match(r"Gene ID:(\S+)", description)
    if match:
        return match[1], ()
    if not description.startswith("{"):
        return "", ()
    try:
        metadata = json.loads(description)
    except ValueError:
        return "", ()
    gene = metadata.get("Ensembl gene")
    gene = gene if isinstance(gene, str) else ""
    if not metadata.get("maneStat"):
        return gene, ()
    aliases = []
    for field in ("Ensembl id", "NCBI id", "Ensembl protein", "NCBI protein"):
        value = metadata.get(field)
        if isinstance(value, str) and re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*\d+(?:\.\d+)?", value):
            aliases.append(value)
    ncbi = metadata.get("NCBI gene")
    if isinstance(ncbi, str) and re.fullmatch(r"GeneID:\d+", ncbi):
        aliases.extend((ncbi, ncbi.split(":")[1]))
    return gene, tuple(aliases)


def read_transcripts(source):
    groups = defaultdict(list)
    with source.open("rb") as stream:
        opener = gzip.open if stream.read(2) == b"\x1f\x8b" else open
    with opener(source, "rt", encoding="utf-8") as stream:
        for number, line in enumerate(stream, 1):
            if line.startswith("#") or not line.strip():
                continue
            fields = line.rstrip("\r\n").split("\t")
            if len(fields) not in (11, 12):
                raise ValueError(f"line {number} requires 11 or 12 tab-separated refBed fields")
            chrom, start, end, _, _, strand, symbol, transcript = fields[:8]
            if not chrom.strip() or not symbol.strip():
                raise ValueError(f"line {number} requires a chromosome and gene symbol")
            if strand not in ("+", "-", "."):
                raise ValueError(f"line {number} has invalid strand (use +, - or .)")
            if not re.fullmatch("[0-9]+", start) or not re.fullmatch("[0-9]+", end) or int(start) >= int(end):
                raise ValueError(f"line {number} needs integer coordinates with 0 <= start < end")
            stable_id, aliases = identifiers(fields[11]) if len(fields) == 12 else ("", ())
            if "," in transcript or "," in stable_id:
                raise ValueError(f"line {number} has a comma in a gene or transcript ID")
            if any(char in stable_id for char in "\r\n\t") or "\0" in line:
                raise ValueError(f"line {number} contains an invalid control character")
            key = (symbol, chrom, strand, stable_id)
            groups[key].append((int(start), int(end), transcript, aliases))
    if not groups:
        raise ValueError("no refBed records found")
    return groups


def loci(groups):
    """Split disjoint occurrences even when the same symbol appears on one strand."""
    for (symbol, chrom, strand, stable_id), records in groups.items():
        left = right = None
        ids = set()
        for start, end, transcript, aliases in sorted(records):
            if right is not None and start >= right:
                yield symbol, chrom, left, right, strand, stable_id, ",".join(sorted(ids))
                ids.clear()
                left = right = None
            if left is None:
                left = start
            right = end if right is None else max(right, end)
            if transcript not in ("", "."):
                ids.add(transcript)
            ids.update(aliases)
        yield symbol, chrom, left, right, strand, stable_id, ",".join(sorted(ids))


def build(source, output, *, search_chromosomes=None):
    if output.exists() and output.samefile(source):
        raise ValueError("the output cannot be the input refBed")
    groups = read_transcripts(source)
    count = sum(len(records) for (_, chrom, _, _), records in groups.items()
                if search_chromosomes is None or chrom in search_chromosomes)
    if not count:
        raise ValueError("no refBed records match the configured chromosome names")
    rows = sorted(loci(groups), key=lambda row: (row[0].lower(), row))
    # Avoid partial indexes if the disk fills. Omit filenames and timestamps
    # so a rebuild of the same data produces the same gzip bytes.
    with tempfile.TemporaryDirectory(dir=output.parent) as directory:
        temporary = Path(directory) / "index.gz"
        with temporary.open("wb") as stream, gzip.GzipFile(
            filename="", fileobj=stream, mode="wb", compresslevel=6, mtime=0
        ) as compressed:
            # Mirror the worker's limits before publishing an unreadable index.
            size = terms = indexed_loci = 0
            for row in rows:
                symbol, chrom, _, _, _, gene, ids = row
                if max(len(symbol), len(chrom), len(gene)) > 1024 or len(ids) > 256 * 1024:
                    raise ValueError(f"oversized index entry for {symbol[:80]}")
                # Validate every locus, but let only searchable ones use the worker budget.
                if search_chromosomes is not None and chrom not in search_chromosomes:
                    continue
                indexed_loci += 1
                terms += 1 + bool(gene) + (ids.count(",") + 1 if ids else 0)
                data = ("\t".join(map(str, row)) + "\n").encode("utf-8")
                size += len(data)
                if size > 32 * 1024**2 or terms > 1_500_000:
                    raise ValueError("index exceeds 32 MiB expanded or 1,500,000 terms")
                compressed.write(data)
        temporary.replace(output)
    print(f"Indexed {count} transcript rows in {indexed_loci} loci into {output}")
    return count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("refbed", type=Path, help="input refBed file")
    parser.add_argument("output", type=Path, nargs="?", help="default is <refbed>.names.tsv.gz")
    args = parser.parse_args()
    try:
        build(args.refbed, args.output or Path(str(args.refbed) + ".names.tsv.gz"))
    except (OSError, EOFError, ValueError, zlib.error) as error:
        parser.error(f"{args.refbed}: {error}")


if __name__ == "__main__":
    main()
