"""Generate the synthetic MICB BigWig pair with pyBigWig 0.3.24.

Run python3 scripts/pangenome-examples/micb-signals.py from the repository root.
These arbitrary signed scores illustrate shared scales, missing bases and zeros.
"""

from pathlib import Path

import pyBigWig

OUTPUT = Path(__file__).resolve().parents[2] / "docs/static/downloads/pangenome"

# PanSN names and lengths agree with HPRC Release 2 and GenArk chrom.sizes.txt
# for GCA_018472595.2 (haplotype 1) and GCA_018471515.2 (haplotype 2).
# Each origin is a zero-based offset on that haplotype's own contig.
PATHS = [
    ("HG00438#1#CM089172.1", 170_276_388, 31_454_000),
    ("HG00438#2#CM089191.1", 172_218_104, 31_430_645),
]

# Half-open offsets from the native origin, followed by hap1 and hap2 scores.
# Leave gaps between some intervals so the plot distinguishes absence from 0.
SIGNALS = [
    (-8500, -8200, 1.5, 2.0),
    (-8200, -7700, 4.0, 0.0),
    (-7700, -7250, 2.5, -2.5),
    (-5900, -5100, -3.5, -5.0),
    (-2800, -2200, 2.0, 6.0),
    (-400, 0, 3.0, 1.5),
    (0, 300, 8.5, -5.25),
    (300, 500, 0.0, 0.0),
    (700, 1000, -3.25, 2.0),
    (2050, 2300, -1.5, 4.0),
    (2450, 2850, 4.0, 6.0),
    (3000, 3450, 2.0, 1.0),
    (5450, 6050, -2.5, 0.0),
    (8550, 9300, 4.0, 2.5),
    (9300, 9600, 6.5, 1.0),
]


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for hap, (contig, size, origin) in enumerate(PATHS, start=1):
        filename = OUTPUT / f"micb-hap{hap}.bw"
        starts = [origin + row[0] for row in SIGNALS]
        ends = [origin + row[1] for row in SIGNALS]
        scores = [row[hap + 1] for row in SIGNALS]
        with pyBigWig.open(str(filename), "w") as track:
            track.addHeader([(contig, size)])
            track.addEntries([contig] * len(starts), starts, ends=ends, values=scores)


if __name__ == "__main__":
    main()
