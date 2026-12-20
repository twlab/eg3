#!/usr/bin/env python3
"""Publish the refBed guide's JSON examples and offline tools ZIP."""

import argparse
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


SCRIPTS = Path(__file__).resolve().parent
ROOT = SCRIPTS.parent
DOWNLOADS = ROOT / "docs/static/downloads/refbed"
CATALOG = ROOT / "eg-tracks/src/models/genomes/hg38/annotationTracks.json"
BUNDLE = "eg3-refbed-tools"
TOOLS = ("README.md", "prepare_gencode.py", "build_refbed_index.py",
         "prepare_refbed_release.py", "test_prepare_gencode.py",
         "test_build_refbed_index.py", "test_prepare_refbed_release.py")


def publish(check):
    genes = json.loads(CATALOG.read_text(encoding="utf-8"))["Genes"]
    track = next(t for t in genes if t["name"] == "gencodeV50")
    examples = {
        "gencode-v50-hg38.json": [dict(track, showOnHubLoad=True)],
        "gencode-v50-hg38-entry.json": track,
    }
    for name, value in examples.items():
        data = (json.dumps(value, indent=2) + "\n").encode()
        if check:
            if (DOWNLOADS / name).read_bytes() != data:
                raise SystemExit(f"Outdated {name}. Run python3 scripts/package_refbed.py")
        else:
            (DOWNLOADS / name).write_bytes(data)

    files = [SCRIPTS / name for name in TOOLS]
    files.extend(DOWNLOADS / name for name in [*examples, "SHA256SUMS"])
    files.append(ROOT / "LICENSE.txt")
    members = {f"{BUNDLE}/{path.name}": path.read_bytes() for path in files}
    target = DOWNLOADS / (BUNDLE + ".zip")
    if check:
        # Compare contents, independent of zlib or OS version.
        with ZipFile(target) as archive:
            if (archive.namelist() != list(members)
                    or any(archive.read(k) != v for k, v in members.items())):
                raise SystemExit("Outdated tools ZIP. Run python3 scripts/package_refbed.py")
    else:
        with ZipFile(target, "w") as archive:
            for name, data in members.items():
                archive.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="verify published examples and ZIP")
    publish(parser.parse_args().check)
