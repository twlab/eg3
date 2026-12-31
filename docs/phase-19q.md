# Phase 19Q — Reopening a pangenome comparison

The [guide](docs/use-the-browser/apps.md#share-a-pangenome-view) describes how to generate a link in the Full browser and review optional public tracks.

## What a link reproduces

The genome and one-based inclusive interval use EG3's standard query parameters. The fragment carries a versioned UTF-8 JSON record encoded with base64url. It identifies a built-in graph, the ordered path names, display mode, assay choices and view-specific settings. Sequence addresses distinguish a base from the insertion immediately before it. Overview records the density metric and selected bin. Walks stores an interval or a zero-length insertion boundary. Counting remains an explicit action on the receiving computer.

The Browser removes the fragment before rendering. An explicit comparison starts a fresh session with the assembly defaults, even when a previous comparison has the same query. The graph panel checks the assembly, coordinates and path names against the selected preset. The HPRC v2.1 preset also verifies the expected graph hash against the database and path index. A Basic mirror can still open the ordinary reference interval.

## Custom sources

Only active tracks on the selected paths are eligible. Each custom track starts unchecked. Both members of a displayed pair must have eligible public URLs. The link includes a selected label, input formats and HTTPS locations keyed by path. The limit is eight track groups and 8,192 characters for the generated URL. Direct public file paths are required. The URL filter cannot determine access rights or prevent someone from entering private text as a label.

The recipient reviews the external URLs before any custom data request. The existing [BigWig](phase-19o.md) and [interval](phase-19p.md) readers still check donor coordinates and request files without login credentials. Files, measurements and computed walk counts are absent from the link. Updated source files can produce different values. For a paper, retain the TSVs, the graph hash and versioned source locations alongside the comparison link.

## Reproduction check

1. Open HPRC v2.1 at hg38 chr6:31502001-31505200, choose Tube and add the two GenArk CAT BigBeds from [19P](phase-19p.md#reproduction) as **CAT spans**. Export intervals.
2. Use **Share view** and select **CAT spans**. Open the link in a separate browser context. Skipping tracks made no requests to those two URLs. Reopening and approving the tracks returned six native intervals, three per donor, with a byte-identical TSV. This tests restoration of the same inputs. It does not establish the biological accuracy of the annotations.
3. Repeat at the same coordinates with different display settings. Checks included a chr17 overview bin, a selected sequence position, a custom Walks interval, and built-in Fiber-seq and RNA signals. The [offline browser regression](../scripts/check-pangenome.mjs) also covers an alternate path on the bundled graph and a malformed fragment.
