# EG3 v65.2.0 release checklist

The [v65.2.0 browser update](../Version.md#6520) adds per-tab recovery, local backups, undo and storage controls to both editions. The [catalog](https://github.com/twlab/eg3-genomes), guide and npm packages have separate release schedules.

For sites upgrading from before v65 with online sessions, [check the guest and account handlers](../backend/README.md#upgrading-for-pangenome-sessions) before publishing. Older handlers can report a successful save and omit the comparison. Static mirrors can use local files and full links without a backend.

For the two official sites, follow the [browser release guide](browser-release.md). Its preparation command builds and checks the Full archive. Reuse that build for the [preview](#check-the-preview) and skip the duplicate Full build below. Keep the separate Basic and service checks.

## Prepare the candidate

- [ ] Record the reviewed commit and check [CI](https://github.com/twlab/eg3/actions/workflows/ci.yml). Use a clean Git checkout, Node.js 22 and Yarn Classic with the frozen lockfile. Build each edition once. Use the same Full build on both official hosts.
- [ ] Verify the logo shows the browser version from [eg-browser/package.json](../eg-browser/package.json) after opening a genome. Check `release`, `edition` and the build ID (`version`) in `eg-browser/dist/version.json` and `eg-browser/dist-basic/version.json`. A rebuild changes the ID even when the release number stays the same.
- [ ] Preview under `/browser/` using a copy of the build. Keep the original `eg-browser/dist/config.json` empty (`{}`). To exercise the public catalog without accounts, use the following settings in the preview copy only.

```json
{
  "genomeCatalogUrl": "https://washu-track-host.s3.amazonaws.com/public/eg3/genomes/index.json"
}
```

The [panel check](../scripts/check-panels.mjs) runs the [startup tests](../scripts/check-startup.mjs) against the compiled browser with intercepted requests. It checks version display, update prompts, keyboard navigation, docking, mobile layout, analytics consent, SNP search, GenArk and HPRC. Run the following from the repository root with Chrome installed, or set `CHROME_PATH` to a Chromium executable. The indexed track, VCF and plot tests use Python 3 with `pysam` installed. Export `PYTHON` with the path to that interpreter if it differs from `python3`. See the [CI instructions](../README.md#continuous-integration) for the unit tests and type checks.

```sh
yarn install --frozen-lockfile
node --test scripts/release/*.test.mjs
node --test scripts/benchmarks/*.test.mjs
yarn package:browser
yarn package:basic
node scripts/benchmarks/run.mjs
node scripts/genome-examples/build.mjs
node --test scripts/genome-examples/data.test.mjs
node scripts/genome-examples/check-browser.mjs
node scripts/benchmarks/run.mjs --basic
node scripts/check-basic.mjs
node scripts/check-tools.mjs
node scripts/check-many-tracks.mjs
node scripts/check-rgbpeak.mjs
node scripts/check-indexed-annotations.mjs
node scripts/check-hic.mjs
node scripts/check-hic.mjs --basic
node scripts/check-vcf.mjs
node scripts/check-vcf.mjs --basic
node scripts/check-app-plots.mjs
node scripts/check-app-plots.mjs --basic
node scripts/check-dynamic.mjs
node scripts/check-interactions.mjs
node scripts/check-interactions.mjs --basic
node scripts/check-panels.mjs
node scripts/check-linked-views.mjs
node scripts/check-settings.mjs
node scripts/verify-browser.mjs
node scripts/verify-browser.mjs --basic
yarn workspace eg3-docs build
yarn test:embed
yarn test:pangenome --linked
node scripts/genome-examples/check-guide.mjs
yarn workspace eg3-docs build:site
node scripts/genome-examples/check-guide.mjs
```

Keep the optional `eg3-browser-basic-*.zip` and `eg3-embed-basic.zip` separate from the full release. Check that hg38 opens with no 3D or animation requests, then open a dynamic track and verify **Apps** → **Export Movie** in the full build. Test an animated GIF and, on a browser with AVC encoding, an MP4.

The [packaging command](../eg-browser/scripts/package-browser.mjs) builds `eg-browser/dist/`, checks the generated files and verifies the filenames and SHA-256 hashes of all 67 built-in assemblies. It writes `eg3-browser-<version>-<build>.zip` and a matching `.sha256` file to the repository's top-level `dist/`. Keep the pair with the reviewed commit ID. Keep the same build for the tests and both sites.

Immediately before transferring the build, run `node scripts/verify-browser.mjs` again. It checks the Full archive checksum and compares every distribution file with the ZIP for the current build ID, except the site-specific `config.json`. Use `--basic` for the Basic mirror. If the comparison fails, stop and check for leftover files or a rebuild. Keep the reviewed ZIP unchanged.

After transferring the pair, verify the ZIP in a private staging directory. For example, replace `BUILD_ID` below with the number in the filename.

```sh
candidate=eg3-browser-65.2.0-BUILD_ID
shasum -a 256 -c "$candidate.sha256" && unzip "$candidate.zip"
```

The ZIP contains the `browser/` tree and omits `browser/config.json`. For an isolated preview, create a configuration there using `{}` or the catalog example above. For upgrades, keep the destination's existing configuration. Never unzip directly into the live web root.

## Check the hosted HPRC data

After the offline checks, run `node scripts/check-hprc-release.mjs` from the repository root with Chrome installed. This opt-in check loads the local Full build, supplies the public catalog in memory and reads real ranges from HPRC, WashU and UCSC. No site files change. It verifies the MICB boundary TSV and reopens a pinned PTPRN2 comparison in a fresh browser context. With both builds present, append `--basic` to check that Basic opens the same link at the reference interval without requesting the graph. If it fails, check the console for the failing source and verify range access before publishing.

## Check the preview

Use separate browser profiles and disposable test data. Keep private links, codes and credentials out of logs and screenshots.

| Check | Expected result |
| --- | --- |
| Startup | With the browser cache disabled, open the picker in a fresh tab. The Network panel shows the catalog index. The track viewer loads after choosing a genome. A direct hg38 link loads the selected assembly. Both paths defer `3Dmol-min.js` until a 3D view opens. |
| [Keyboard route](docs/use-the-browser/browsing-ui.md#keyboard-shortcuts) | Type `hg38`, Tab to the matching assembly and press Enter. Open the coordinates, type `TP53`, choose a gene with the arrow keys and open a transcript. Add an annotation track and verify that focus stays on **Added**. |
| [Touch controls](docs/use-the-browser/browsing-ui.md#on-a-phone-or-tablet) | Pan horizontally and scroll vertically. Select an interval with **Zoom**, drag a plot with **Reorder**, then tap **Done**. Check that widening the view restores the preferred label width. |
| Interrupted downloads | On a local preview, run `yarn test:ui --reuse panels plots` against the packaged Full build. Check that Share and the plot color picker recover after two failed requests and reopen without a fourth download. |
| [Example projects](docs/use-the-browser/real-genomes.md) | In Full and Basic, open **Choose a genome → Try a project**. Confirm no ZIP loads until you select a project. Check **DNA included** and choose **Open project**. Find GAL1 with `YBR020W` in yeast and four *ey* transcripts with `FBgn0005558` on fly chromosome 4. |
| [Browser footer](docs/embedding.md#html-iframe) | Open hg38 directly. Check that **Terms of Use** opens the [license](https://github.com/twlab/eg3/blob/main/LICENSE.txt) in a new tab. Load the same URL in an iframe and verify that the tracks appear without the footer. |
| Same-tab links | From hg38, follow `?genome=mm10` in the same tab. Only mm10 should load. Reload, open **Sessions → Switch Session**, and confirm that hg38 loads when you switch back. |
| Region and session | Open `?genome=hg38&position=chr17:7660000-7690000`, rename the local session, reload and check the same region. A full Share link opens an independent copy. |
| Genes and variants | Search hg38 for `TP53`, open a transcript and inspect its popup. Try `rs7412` on hg19 and hg38. Each shows its own assembly's location. On mm10 the SNP field is absent. |
| [Custom assembly](https://epgg.github.io/use-the-browser/pick-genome#fasta-genes) | In Full and Basic with an empty site configuration, choose **Add custom genome → FASTA or sizes → Example FASTA + genes → Start at DEMO1 → Save and open**. Check **Apps → Fetch Sequence → Fetch** returns 75 bases for `ctgA:11-85`. Search for `DEMO1` and compare the two isoforms. Repeat with **Example sizes** and **Tracks → Build Gene Track → Try an example**. |
| [Reference files](https://epgg.github.io/use-the-browser/pick-genome#local-fasta) | Cancel and restart a local FASTA scan. Use **Download individual files** to download the `.fai` and reopen the unchanged FASTA with it. Try the BGZF example with both indexes and fetch across a block boundary. Check that a 3 GB reference supports reads beyond 2 GiB and still allows a genes-only export. |
| [Public references](https://epgg.github.io/use-the-browser/pick-genome#remember-fasta) | Check a temporary URL stays out of genome JSON and project files. Remember a public FASTA, refresh and verify automatic reconnection. In a fresh profile, confirm a project with public links makes no reference requests before consent. |
| [Genome projects](https://epgg.github.io/use-the-browser/pick-genome#genome-project) | In **Share → Save project ZIP**, confirm local DNA starts unchecked. Verify **Tracks → Save Genome Project** still works. Export with and without DNA. In a fresh profile open each ZIP and check gene search and the region. Only the DNA copy should provide bases offline. Check the [DNA demo](docs/use-the-browser/img/demo-genes.eg3.zip) and the [v1 example](docs/use-the-browser/img/example.eg3.zip). In the latter, find `ALT1` on chromosome 2 under **Second release**. |
| [Project transfer](docs/use-the-browser/real-genomes.md) | Build yeast and fly projects from FASTA and GTF, refresh and export each ZIP with DNA. Open it in a separate offline profile. Check the region, transcript IDs and 40 bases in both profiles. The genome example test automates this check. |
| [Local files](docs/use-the-browser/pick-genome.md#remember-local-files) | In both editions, check **Keep DNA and genes after refresh** starts unchecked. Enable it, save, reload and verify the 75 bases and both isoforms. Choose **Forget all**, reload and use **Choose files** in the center of the track to restore the genes from the original annotation. Check that a linked file with revoked access asks for permission only on **Reconnect** and a changed file stays disconnected. |
| [Saved assemblies](docs/use-the-browser/pick-genome.md#manage-genomes) | Edit the display name, opening region and hosted refBed of a custom genome. Verify a new session uses the changes and the previous one keeps its view. Replace a local gene track with a same-name rebuild, verify gene search and styling, then test **Undo** and **Redo**. Remember the new files before reloading. |
| [GenomeHub export](docs/genomehub.md#export-from-browser) | Open **Share → Export for web hosting** and confirm DNA is off by default. Export the [example](docs/use-the-browser/custom-genome-example.md) with DNA and searchable genes, serve the extracted files over HTTPS with byte ranges and use **Copy Browser link** in a fresh profile. Confirm the assembly review appears before opening. Check the opening region, both isoforms and the reference sequence. |
| [Data hub](https://epgg.github.io/datahub#builder) | On hg38, use **Tracks → Build Data Hub → Spreadsheet** with the [Excel example](static/downloads/hub-builder/eg3-hub.xlsx). Confirm three tracks, the GENCODE v50 gene search index and the Assay column. Download the JSON and compare it with the [CSV example](static/downloads/hub-builder/eg3-hub.csv) imported using the same settings. |
| [Comparative tracks](https://epgg.github.io/use-the-browser/comparative-browsing#show-tracks-of-the-query-genome) | From hg38, use **Annotation Tracks** to add **Query mouse mm10 to hg38 blastz**. Confirm **Assembly** offers both hg38 and mm10 in Remote Tracks and Local Tracks. |
| [Public tracks](docs/use-the-browser/tracks-menu.md#public-data-hubs) | On hg38, filter the UCSC directory and open a hub. Select a supported track. Search ENCODE ChIP signals for `K562 H3K27ac` and 4DN for `WTC-11 cardiac`. Check the first query in Track Facet Table against a loaded hub. For mirrors using their own catalog, [verify the ENCODE files](docs/installation.md#optional-genome-catalog). |
| [Search Public Data](docs/use-the-browser/tracks-menu.md#search-public-data) | Search for `heart` on hg38. Check hub results, ENCODE and 4DN. Open one hub and find a track inside it. |
| [Region Set View](docs/use-the-browser/apps.md#region-set-view) | Create the 12-promoter example and verify TP53 spans chr17:7685547–7689546 in reverse. Zoom, highlight and return with **Exit**. Confirm the previous position is restored. |
| [Figure record](docs/use-the-browser/apps.md#save-a-figure-record) | Export the promoter view as SVG with a figure record. Check 12 ordered intervals with four reverse windows, no file URLs by default and only the reviewed URLs after opting in. |
| [Indexed genes](docs/tracks/searchable-refbed.md#remote) | On hg38, add GENCODE v50 in Remote Tracks with **Use default**. Check the name index ends in `.names.tsv.gz` and **Build a name index** opens the [instructions](docs/tracks/searchable-refbed.md#existing). In **Apps → Region Set View**, create a set from `TP53` and `EGFR` using that source. |
| [Track List](docs/use-the-browser/tracks-menu.md#track-list) | Check tracks from two groups, filter to one group and move the matches. Confirm the other checked rows are excluded from the action. Remove the matches and use **Undo**. Then remove them again and check **Restore matches** puts the rows at the bottom with their settings. |
| [Variants](docs/tracks/file-tracks.md#vcf) | Open a local compressed VCF and its Tabix index. Check a sample genotype. Open a remote VCF and reload it after replacing both remote files at the same URLs. |
| [Track Calculations](docs/use-the-browser/apps.md#compare-two-signals-at-pvalb) | In Full and Basic, calculate log₂ fold change at *Pvalb* with pseudocount 1. Swap OPC and PVALB, calculate again and check that the signs reverse. Add the result and download the bedGraph. |
| [Signal averaging](docs/use-the-browser/apps.md#choose-how-to-average-signal) | Check that new plots use **Covered bases**. Confirm a measured zero counts toward coverage and a gap does not. Reopen a legacy analysis and verify the averaging choice and values. |
| [Heatmap comparison](docs/use-the-browser/apps.md#compare-and-cluster-heatmaps) | On hg38, open the two-track 12-promoter example, check aligned rows and linked zoom, then save cluster 2. Select **Enter View** and check MYC followed by TP53. |
| [Scatter selections](docs/use-the-browser/apps.md#create-a-set-from-selected-points) | Select a subset with the lasso, create a region set and verify it contains only the selected intervals. Confirm the original set is unchanged. |
| [Gene Plot and Scatter Plot](docs/use-the-browser/apps.md#gene-plot) | Compare two signals over a region set. Resize the panel, export Gene Plot as SVG and select points in Scatter Plot before downloading PNG. |
| [Saved analysis](docs/use-the-browser/apps.md#save-and-reopen-an-analysis) | On hg38 with no source signals loaded, open the guide’s 12-promoter examples. Expect 50 boxes in Gene Plot and 12 points with `R = 0.7825` in Scatter Plot. Select points, export ZIP, then open its extracted `analysis.json`. The selection should return and `values.tsv` should contain all 12 points. |
| [Figure metadata](docs/use-the-browser/apps.md#include-metadata-in-a-figure) | On mm10, use the [CH12 example](static/downloads/dynamic-mm10-signals.json) with **sample**, **assay** and **mark** visible. Check column order, mark colors and **Color key** in SVG, PDF and PNG. Clear **Metadata** in Screenshot and confirm the columns disappear only from the figure. |
| [Figures](docs/use-the-browser/apps.md#screenshot) | Include a static track below the viewport using **Use browser selection**. Set the title and label width. Pan and choose **Retake Screenshot**. Check that the region changes, the chosen rows and styling persist and the SVG, PDF and 2× PNG open. |
| [Restored tracks](../Version.md#reopen-tracks-from-the-2022-browser) | On both editions, open the hg38 [peak](static/downloads/rgbpeak/hub.json) and [segment](static/downloads/segments/hub.json) examples at `chr17:7660000-7690000`. Check bar heights, colors, segment details and SVG output. Find `4dn image data` in Public Data Hubs and inspect a [microscopy interval](https://epgg.github.io/tracks/image-tracks#4dn). |
| [Linked views](docs/tracks/3d.md#compare-a-locus-with-microscopy) | In the hg19 example, choose **Show in 3D** on HOXA1. Rotate the model, float it and dock it again. The camera, labels and region should stay in place. Open a microscopy thumbnail, choose **Figure 1 layout** and navigate back from a structure segment. If IDR denies full resolution, check for a labeled preview and an OMERO link. |
| [Movie export](docs/use-the-browser/apps.md#export-movie) | On the Full mirror, create a dynamic track from two signals. Pause on the second frame. Export a GIF and an MP4 where supported. The downloads start with the first frame and the track stays paused on the second. |
| [Interactions](docs/tracks/interaction-views.md) | On Full and Basic, load the hg19 example hub. Check K562 in Circlet, pan with **Keep open** and download SVG. On GM12878, select **Whole genome** in Chord and verify the bin size and unnormalized label. |
| [Basic](docs/installation.md#basic-builds) | Open a session with ordinary, dynamic and 3D tracks. Check the ordinary tracks load, unsupported rows are identified, and opening the session in Full restores those tracks. |
| [GenArk](docs/use-the-browser/pick-genome.md#explore-genark) | Search for `giant panda`, open `GCF_002007445.2`, choose a `TP53` transcript and reload. The assembly and position persist. |
| [Saved comparison](docs/use-the-browser/manage-sessions.md#save-a-pangenome-comparison) | In Full, open MICB, select Tube and change a haplotype. Check that reloading and importing a session file preserve the paths in order, the mode and regular tracks. On sites offering online saves, reopen a test comparison in a separate browser. |
| [Custom sources](docs/use-the-browser/apps.md#share-a-pangenome-view) | Use **Share view** to opt into a public graph and index. Open the link in a fresh tab. Verify neither file is requested before approval or after **Skip graph**. Reopen and choose **Open graph**. Check the next share starts unchecked and the custom sources stay out of session JSON. |
| [Pangenome](docs/use-the-browser/apps.md#pangenome) | In Full, choose **hg38 → Apps → Pangenome → Open at MICB**. Check that the video link opens the seven lessons. Drag the graph and verify the main region moves. Use **Examples → MICB insertion → Walks → Count walks → Boundaries**. On HG00438#1, select −8. Check that two sites enter, two leave and the export contains 17 rows. |
| [Shared CpG](docs/use-the-browser/apps.md#pin-and-share-a-cpg) | Select **Examples → PTPRN2 · AluYb8** and pin CpG 157,558,159. Copy **Share view** into a fresh Full browser. Verify HG00438#2 and #1 show 87.1% and 50% and a difference of +37.1 pp. On Basic, open the link under the Basic origin and check that the hg38 interval opens with a Full browser notice. |
| [HPRC](docs/use-the-browser/pick-genome.md#hprc) | Search for `HG00438`. Open Hap 2 and check CAT genes and ONT methylation. Compare both haplotypes on hg38, then on CHM13 v2.0. Each alignment has its own tracks. Opening from the same reference preserves the single-region position. |
| Mirrors and outages | First test with `{}`. Then restore `genomeCatalogUrl`, block the catalog index and reload. In both cases, opening hg38 should fetch `/browser/assets/genomes/hg38-<hash>.json` from the same origin. Unblock the catalog and reload to recover the additional collections. |
| Embedding docs | Open the [embedding guide](https://epgg.github.io/embedding) after documentation publication. Verify the standard and Basic JavaScript ZIPs and the `@twlab/eg` 64.2.0 download. Compare the downloaded archive’s [integrity](../eg-browser/embed/RELEASING.md#verify) with `npm view @twlab/eg@64.2.0 dist.integrity`. Use the published archive for this comparison. Rebuilding the package from newer source can change its contents. In the gene explorer, switch from TP53 to EGFR and select a TP53 transcript with **Find gene**. |
| Update prompt | Simulate a changed build ID with a partly filled Remote Tracks form. Dismiss the refresh notice and check that the form is intact. |
| [Session upgrade](browser-release.md#recover-or-resume) | Save two different views in the previous build. Refresh both tabs after upgrading. Edit each one and reload. Check both positions and the two entries in the session list. |
| [Local backups](docs/use-the-browser/manage-sessions.md#back-up-and-restore-local-sessions) | Back up both sessions. Restore one as a new copy. Review its size under **Storage**, delete the inactive copy and undo the deletion. Verify that the original sessions also remain. |
| Reload an existing view | Keep a tab on the previous build, zoom away from the initial location and record the position and track list. Switch the preview to the new files on the same origin while retaining older assets. Return to the tab, choose **Refresh** and verify the same view opens under v65.2.0. Switching tabs again should leave the notice hidden. |
| Online features | With [staging settings](../backend/README.md#connect-a-staging-browser), recheck email sign-in across reloads, guest and private sessions, sharing and revocation, legacy reads, TinyURL and Go Live with a follower. Follow the [service checks](release-63.md#test-in-separate-browser-profiles). Mocked tests cannot confirm email delivery or proxy behavior. |

## Publish and recover

Use the [official release commands](browser-release.md#publish-after-approval) for routine updates. The following checklist also covers manual recovery. Publishing the documentation leaves both browser hosts unchanged.

1. Back up each site's existing assets, page, version file and configuration outside the public web root. Preserve each host's `/browser/config.json`, including its sign-in settings, catalog URL and original [legacy read deadline](docs/installation.md#read-old-links-after-switching-to-aws). Never replace it with the empty build default or a preview configuration.
2. Follow the existing [AWS mirror procedure](release-63.md#publish-the-aws-mirror) with the tested `eg-browser/dist/` and [WashU transfer order](release-63.md#official-sites) with the extracted ZIP. Skip rebuilding and leave each configuration in place. Copy the entire asset tree recursively, including `assets/genomes/`, and keep `3Dmol-min.js` at the browser root. Preserve the original paths. Publish `index.html` after the assets and `version.json` last. Keep older scripts, styles and genome files available for tabs opened before the update.
3. Verify one host before updating the next. Compare the 67 public JSON files at their candidate paths against the build checksums. Older hashed copies can coexist on the server. Check [WashU](https://epigenomegateway.wustl.edu/browser/) and the [AWS mirror](https://epigenomegateway.org/browser/) in fresh tabs. Verify that `/browser/version.json` reports `release` equal to `65.2.0`, `edition` equal to `full` and `version` equal to the tested Full build ID. Repeat the Pangenome and shared CpG checks on each host with its own catalog settings. Open an example project from the picker to check the guide download on each host. Open hg38, try a public collection and a linked 3D view and verify sign-in and session restoration. In a previously open tab, verify the refresh notice.
4. If the upgrade fails, stop the rollout. Restore the affected host's previous assets, page and version file. Verify the site configuration independently and preserve any later settings changes. Invalidate the browser paths on CloudFront for the AWS mirror. Verify the previous build and session links. Keep the catalog, account pool and session storage in place.
