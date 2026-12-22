"""Plot all paired FASTA preparation times from a complete EG3 paper run."""

import argparse
import csv
import math
from pathlib import Path
from statistics import median

import matplotlib as mpl

mpl.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D
from matplotlib.ticker import FuncFormatter, NullLocator

SIZES = {1_000_000: "1 Mb", 100_000_000: "100 Mb", 3_000_000_000: "3 Gb"}
ROUNDS = range(1, 7)
STYLES = [("index", "FASTA with .fai", "#126597", "o"),
          ("scan", "FASTA alone", "#b34b19", "s")]


def read_pairs(source):
    """Reject duplicate, missing and nonpositive values before log scaling."""
    timings = {}
    with source.open(newline="", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            if row["mode"] == "genes":
                continue
            key = (int(row["bases"]), int(row["round"]), row["mode"])
            ms = float(row["prep"])
            if key in timings or not math.isfinite(ms) or ms <= 0:
                raise ValueError(f"Invalid or repeated time for {key}")
            timings[key] = ms
    expected = {(size, r, mode) for size in SIZES for r in ROUNDS for mode, *_ in STYLES}
    if timings.keys() != expected:
        raise ValueError("Expected six matched FASTA pairs at each of three sizes")
    return {size: [(timings[size, r, "index"], timings[size, r, "scan"]) for r in ROUNDS]
            for size in SIZES}


def draw(pairs):
    mpl.rcParams.update({
        "font.family": "sans-serif", "font.sans-serif": ["DejaVu Sans"],
        "font.size": 8, "text.color": "#202932",
        "axes.labelcolor": "#202932", "axes.edgecolor": "#576572",
        "xtick.color": "#394752", "ytick.color": "#202932",
        "pdf.fonttype": 42, "svg.fonttype": "none", "svg.hashsalt": "eg3-prep",
    })
    fig, ax = plt.subplots(figsize=(180 / 25.4, 87 / 25.4))
    fig.subplots_adjust(left=0.12, right=0.965, bottom=0.19, top=0.86)
    ax.set_xscale("log")
    low = min(min(pair) for rows in pairs.values() for pair in rows)
    high = max(max(pair) for rows in pairs.values() for pair in rows)
    ax.set_xlim(low / 1.45, high * 1.4)
    ax.set_ylim(22.25, -1.25)
    ax.set_yticks([2.5, 10.5, 18.5], labels=list(SIZES.values()), fontsize=9)
    ax.tick_params(axis="y", length=0, pad=8)
    ax.tick_params(axis="x", length=3, width=0.6, pad=4)
    ax.xaxis.set_major_formatter(FuncFormatter(lambda x, _: f"{x:,g}"))
    ax.xaxis.set_minor_locator(NullLocator())
    ax.set_xlabel("FASTA preparation time (ms, log scale)", labelpad=6, fontsize=9)
    ax.spines[["top", "right", "left"]].set_visible(False)
    ax.spines["bottom"].set_linewidth(0.6)
    ax.grid(axis="x", color="#dbe3e9", linewidth=0.55)
    for i, rows in enumerate(pairs.values()):
        for j, pair in enumerate(rows):
            y = i * 8 + j
            ax.plot(pair, [y, y], color="#a7b5bf", lw=0.75, zorder=2)
            for ms, (_, _, color, marker) in zip(pair, STYLES):
                ax.plot(ms, y, color=color, marker=marker, ms=4.1, mew=0, zorder=3)
    handles = [Line2D([], [], color=c, marker=m, linestyle="none", markersize=5,
                      markeredgewidth=0, label=label) for _, label, c, m in STYLES]
    ax.legend(handles=handles, loc="lower left", bbox_to_anchor=(0, 1.03), ncol=2,
              handlelength=1, handletextpad=0.5, borderaxespad=0, frameon=False)
    return fig


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("trials", type=Path)
    parser.add_argument("output", type=Path, help="Output file stem without an extension")
    args = parser.parse_args()
    pairs = read_pairs(args.trials)
    for size, rows in pairs.items():
        delta = [scan - index for index, scan in rows]
        print(f"{SIZES[size]}  paired difference in ms  median {median(delta):.2f}"
              f"  range {min(delta):.2f} to {max(delta):.2f}")
    fig = draw(pairs)
    fig.savefig(f"{args.output}.svg", metadata={"Date": None})
    # Matplotlib leaves trailing spaces in multiline SVG paths.
    svg = Path(f"{args.output}.svg")
    lines = svg.read_text(encoding="utf-8").splitlines()
    svg.write_text("\n".join(line.rstrip() for line in lines) + "\n", encoding="utf-8")
    fig.savefig(f"{args.output}.pdf", metadata={"CreationDate": None})
    fig.savefig(f"{args.output}.png", dpi=300)
    fig.savefig(f"{args.output}.tiff", dpi=600, pil_kwargs={"compression": "tiff_lzw"})
    plt.close(fig)


if __name__ == "__main__":
    main()
