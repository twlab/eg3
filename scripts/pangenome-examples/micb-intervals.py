"""Generate the synthetic MICB BED6 and BigBed pairs with pybigtools 0.3.0.

Run python3 scripts/pangenome-examples/micb-intervals.py from the repository root.
All annotations and scores are illustrative and have no biological interpretation.
"""

from pathlib import Path

import pybigtools

OUTPUT = Path(__file__).resolve().parents[2] / "docs/static/downloads/pangenome"

BED6 = """table bed6
"Synthetic MICB annotations"
(
    string chrom; "Native path"
    uint chromStart; "Zero-based start"
    uint chromEnd; "Exclusive end"
    string name; "Feature label"
    uint score; "Score from 0 to 1000"
    char[1] strand; "Native strand"
)
"""

# Same HPRC Release 2 contigs, lengths and zero-based origins as micb-signals.py.
PATHS = [
    ("HG00438#1#CM089172.1", 170_276_388, 31_454_000),
    ("HG00438#2#CM089191.1", 172_218_104, 31_430_645),
]

# Half-open offsets, name, strand and the two BED scores.
# Promoter and Antisense overlap. Only haplotype 1 has Peak-H1.
INTERVALS = [
    (95, 415, "Enhancer", "+", 850, 600),
    (670, 940, "CTCF", "-", 700, 700),
    (1140, 1450, "Promoter", "+", 960, 960),
    (1330, 1590, "Antisense", "-", 460, 460),
    (1870, 2180, "Peak-H1", "+", 640, None),
    (2510, 2840, "Silencer", "-", 580, 580),
]


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for hap, (contig, size, origin) in enumerate(PATHS, start=1):
        rows = []
        for start, end, name, strand, score1, score2 in INTERVALS:
            score = score1 if hap == 1 else score2
            if score is not None:
                rest = f"{name}\t{score}\t{strand}"
                rows.append((contig, origin + start, origin + end, rest))

        path = OUTPUT / f"micb-hap{hap}"
        with path.with_suffix(".bed").open("w", encoding="ascii", newline="\n") as bed:
            for row in rows:
                print(*row, sep="\t", file=bed)
        writer = pybigtools.open(str(path.with_suffix(".bb")), "w")
        writer.write({contig: size}, rows, autosql=BED6)


if __name__ == "__main__":
    main()
