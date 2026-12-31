---
sidebar_position: 6.2
sidebar_label: Publish GenomeHubs
description: Export a custom genome with searchable genes for static hosting, or maintain a multi-assembly catalog with the GenomeHub tools.
---

import useBaseUrl from '@docusaurus/useBaseUrl';

# Publish GenomeHubs

A GenomeHub groups assemblies in the [genome picker](./use-the-browser/pick-genome.md#genome-collections). You can maintain each hub, chromosome list and annotation menu in a separate file. The publishing tool combines them into a small picker index and one JSON file per assembly. Visitors download the index and the assemblies they open.

## Export a GenomeHub from the Browser {#export-from-browser}

Use **Share → Export for web hosting** or **Tracks → Save Genome Project → GenomeHub** to prepare one custom assembly for S3 or another HTTPS site. The Browser builds a ZIP on your device. You choose when and where to publish it. To send searchable local genes with the assembly without hosting files, use [Save project ZIP](./use-the-browser/pick-genome.md#genome-project) and send the intact project ZIP to your colleague.

### Try the example

1. Choose **Add custom genome → FASTA or sizes → Example FASTA + genes**, then **Start at DEMO1**. Set **Assembly ID** to `demo-v1` and **Track label** to `Demo genes`. Click **Save and open**. For your own data, [open a FASTA with a GTF or GFF3](./use-the-browser/pick-genome.md#fasta-genes) and navigate to the region visitors should see first.
2. Open **Share → Export for web hosting**. Set **Hub name** to `Teaching genomes` and **Species** to `Example species`. The assembly ID determines the JSON filename. Changing it here leaves your local assembly unchanged.
3. Enter the final **Public folder URL**. Replace `https://data.example.org/genomes/demo-v1/` with a new folder on your site. For S3, use the public HTTPS address of the folder. Leave out `s3://`, filenames, credentials and query parameters. The Browser writes this address into the assembly file without contacting the host.
4. Keep **Demo genes** selected and check **Include local FASTA in the ZIP** for the example. Click **Download GenomeHub ZIP** to save `demo-v1.genomehub.zip`.

![GenomeHub export with the opening region, public folder, searchable gene track and optional DNA](./use-the-browser/img/genomehub-export.png)

**Review the data before publishing.** You can include up to 100 searchable local refBed tracks or export the assembly alone. Each selected track opens by default and includes both its region and name indexes. Remote tracks and session settings stay out of the ZIP. DNA is off by default. Including a local FASTA makes the full sequence and its headers available to readers.

The combined files must fit within 256 MiB, with a limit of 8 MiB per JSON file. For a larger reference, [save public FASTA and index addresses](./use-the-browser/pick-genome.md#remember-fasta) first and select **Include public FASTA links in the ZIP**. Readers will fetch the sequence from that host.

### Host the files and share the assembly

![Ready to host with separate buttons for the Browser link, assembly URL and mirror setting](./use-the-browser/img/genomehub-ready.png)

1. Extract the ZIP. In your hosting service, open the folder you entered above. Upload the data files and indexes first, then `demo-v1.json` and finally `index.json`. Keep the filenames unchanged and place the files directly in that folder. If the folder address changes, use **Edit export** and download a fresh ZIP.
2. Check that readers can open the files without signing in. Allow [CORS and byte-range requests](./tracks/file-tracks.md#configure-your-web-server-to-enable-cors) from the Browser site. Serve JSON as `application/json`. Preserve the bytes of compressed files by leaving `Content-Encoding` unset for `.gz` files.
3. Choose how readers will open the genome.

| Audience | What to share |
| --- | --- |
| Colleagues using Browser v64.9.0 or later | Click **Copy Browser link** and send it to your readers. The link opens the [assembly review](#open-hosted-assembly) on the same Browser site or mirror. |
| Older sites, including v64.8.0 | Click **Copy assembly URL**. Readers save `demo-v1.json`, choose **Add custom genome → [Import JSON](./use-the-browser/pick-genome.md#import-json)** and review any public FASTA links. Select the reference to enable DNA, import the genome and open it under [**Manage genomes**](./use-the-browser/pick-genome.md#manage-genomes). |
| A JavaScript or React panel | In [@twlab/eg 64.2.0 and later](./embedding.md#custom-genomes-in-a-panel), use **Copy assembly URL** for `genomeUrl`. The panel opens the assembly directly. |
| A dedicated mirror | Click **Copy setting** and add the field inside the mirror’s [`config.json`](./installation.md#optional-genome-catalog). Reload and choose **Teaching genomes → Example species → demo-v1** in the picker. |
| A mirror with an existing catalog | Keep your current `genomeCatalogUrl`. [Add the assembly](#assembly) to the existing catalog and [verify it before publishing](#publish). Replacing its index with this one would remove the other assemblies from the picker. |

### Open a shared assembly {#open-hosted-assembly}

1. Follow the Browser link. **Open hosted assembly** shows the assembly ID, sequence count and opening region. Expand the source names to check the file addresses. At this point the Browser has requested only the assembly JSON from the publisher.
2. Check **Save and connect the public FASTA** if you want DNA. Leave it unchecked to use gene search without connecting the reference.
3. Click **Open assembly** to save the definition in **My genomes** on this device and start a session. The gene tracks load from the listed hosts. **Cancel** leaves your saved assemblies unchanged.

![Reviewing demo-v1 with one searchable gene track and an optional public DNA reference](./use-the-browser/img/genomehub-open.png)

If a matching definition is already saved, you can reuse it with the same FASTA choice. If the publisher changed the assembly or the ID belongs to another genome, enter a different **Assembly ID** to keep both. To open at a specific region, add a [position to the Browser link](./url-params.md#genomeurl).

**Test in a fresh browser profile.** The example opens at `ctgA:11-85`. Click the coordinates and search for `DEMO1`. Both `DEMO_T1` and `DEMO_T2` should appear. With DNA enabled, **Apps → Fetch Sequence → Fetch** returns 75 bases at the opening region.

## Download the tools

<a className="button button--primary margin-bottom--md" href={useBaseUrl('/downloads/eg3-genomehub-tools.zip')} download="eg3-genomehub-tools.zip">Download GenomeHub tools (ZIP)</a>

Install [Node.js 22](https://nodejs.org/), extract the ZIP and open a terminal in the folder containing `genomehub.cjs`. Only the optional [GenArk import](#genark) needs a network connection to download missing metadata. The other commands run offline. No AWS account or Browser source code is required.

## Set up a local copy

For a GenArk-only catalog, skip to [Import assemblies from UCSC GenArk](#genark). To include the built-in genomes or your existing assemblies, choose one starting catalog.

- **Existing mirror** — Copy its published `index.json` and all referenced assembly JSON files into `./genomes`. Run `node genomehub.cjs verify ./genomes` to check the copy.
- **New mirror** — Run `node genomehub.cjs export ./genomes` once to export the 67 built-in assemblies into a new directory.

Split this catalog into editable files in a **new** directory.

```sh
node genomehub.cjs split ./genomes ./source
```

Keep `source` in version control and make future edits there. A build can overwrite changes made directly in `genomes`.

| File under `source/` | What to edit |
| --- | --- |
| `index.json` | Ordered hub IDs and the default hub |
| `hubs/default.json` | Tree of Life label, species, logos and assembly IDs |
| `assemblies/hg38/genome.json` | Assembly ID, opening region, sequence source (`twoBitURL` or `publicFasta`), SNP search and default tracks |
| `assemblies/hg38/chromosomes.json` | Ordered array of chromosome names and lengths |
| `assemblies/hg38/cytobands.json` | Bands for the chromosome ideogram |
| `assemblies/hg38/annotationTracks.json` | Track groups in **Annotation Tracks**, including `Genes` |
| `assemblies/hg38/publicHubs.json` | Track data hubs for this assembly, stored as `publicHubList` and `publicHubData` |

## Configure SNP search {#snp-search}

In `source/assemblies/<ID>/genome.json`, add `snpSearch` at the same level as `defaultRegion`. Custom genome uploads use the same field. For **hg38**, use this setting.

```json
{
  "snpSearch": { "species": "human", "assembly": "GRCh38" }
}
```

For **hg19**, use `"assembly": "GRCh37"` with the same species. EG3 uses the [Ensembl GRCh37 service](https://grch37.rest.ensembl.org/documentation/info/variation_id) for GRCh37 and the [current Ensembl service](https://rest.ensembl.org/documentation/info/variation_id) for other assemblies. No API URL or key is required.

- To hide the field, set `"snpSearch": false`. Older site files that omit it inherit the hg19 or hg38 default only if their chromosome map matches the built-in assembly.
- New assemblies and custom uploads default to no SNP search. Enable it only after checking that Ensembl has variation data for that species on the **same assembly**. Check the exact `assembly_name` in a known variant's mappings. Sharing a species name alone is insufficient. For example, GRCh38 coordinates cannot be used on T2T-CHM13.
- Rebuild the catalog, reload the genome and [test a known ID](./use-the-browser/browsing-ui.md#snp-search). The Browser checks the assembly, chromosome and coordinate bounds before offering a location. This setting controls ID lookup independently of the SNP display track.

## Enable on-demand GenArk search {#genark-directory}

To let users [explore UCSC GenArk](./use-the-browser/pick-genome.md#explore-genark) without importing every assembly, add `"ucscGenArk": true` alongside `id`, `label` and `species` in one existing version 2 hub, for example `source/hubs/genark.json`. Keep its species list. [Rebuild and publish](#publish) the index. Older Browser versions ignore the optional field. Omit it or set it to `false` on every hub to keep a mirror limited to its own catalog.

- The picker loads the [UCSC directory](https://hgdownload.soe.ucsc.edu/hubs/UCSC_GI.assemblyHubList.txt) once per page on **Explore UCSC GenArk** or when opening a directory-only accession. Ordinary startup and searches of your site collections skip it. Only the selected assembly needs its `hub.txt` and chromosome sizes. The directory is about 6 MB and changes as UCSC adds assemblies.
- Allow HTTPS reads from `hgdownload.soe.ucsc.edu` in your site's content security policy. Directory and hub requests omit credentials and referrers. Search terms stay in the browser. The directory has a 16 MiB decoded limit, each metadata file has an 8 MiB limit, and each UCSC metadata request times out after 30 seconds.
- The Browser verifies membership and the exact accession version, validates chromosome sizes, region and tracks, and uses the same supported annotations as the importer below. Site JSON takes priority even when a listed file fails to load. UCSC availability, file compatibility and search indexes vary by assembly.

Try `?genome=GCF_002007445.2` on your mirror and check that `?genome=hg38` still uses your usual tracks. Links and sessions for directory-only assemblies depend on UCSC and the catalog setting. Import an assembly into your site catalog to keep a reviewed definition, customize defaults or offer it to older clients. For a fully self-hosted setup you also need to host the linked sequence, track and index files under their applicable terms.

### HPRC Release 2 {#hprc}

For the [paired sample picker](./use-the-browser/pick-genome.md#hprc), include these fields in the same version 2 hub. Keep its existing `id`, `label` and `species`. The example enables one sample.

```json
{
  "ucscGenArk": true,
  "hprcRelease2": {
    "HG00438": {
      "hap1": "GCA_018472595.2",
      "hap2": "GCA_018471515.2",
      "population": "CHS"
    }
  }
}
```

Use one entry per sample and two unique versioned GenBank accessions per entry. The three-letter population code is optional. Follow the [EG3 catalog refresh instructions](https://github.com/twlab/eg3-genomes#hprc-pangenome), then rebuild and publish the index. Omit `hprcRelease2` to keep GenArk search alone.

**Older Release 2 catalogs.** HG01978, HG02257 and HG03516 have [six mismatched accession links](https://github.com/human-pangenomics/hprc_intermediate_assembly/issues/22) in the original release table. EG3 recognizes the exact old pairs and uses the [order verified against the FASTA indexes](https://github.com/twlab/eg3-genomes#hprc-release-2-assembly-identity) for the picker and graph lookups. Already corrected pairs and other accession versions keep their supplied order. A saved link specifying an accession still opens that assembly. If you chose one of these samples by haplotype in an older browser, reselect it in **HPRC Pangenome** to check the accession before comparing signals.

- The sample list comes from the catalog. Pinned accessions skip the directory download. The browser reads the selected assembly's metadata and native tracks from [UCSC](https://hgdownload.soe.ucsc.edu/hubs/HPRC/index.html) unless your site provides that assembly.
- **Compare epigenomes** loads the [portal track table](https://epigenome.humanpangenome.org/data/tracks.tsv) on demand and reuses it for this page. In parallel it requests the public file listing for the selected sample from the HPRC S3 bucket. A complete listing lets the browser hide missing tracks and indexes. If listing is unavailable, it uses the portal table alone. It requires both alignments for the selected sample and reference. Use the standard `hg38` and `t2t-chm13-v2.0` reference definitions. The browser uses the portal's query IDs and alignments for these tracks. It does not copy portal tracks onto the UCSC assemblies.
- Allow HTTPS reads from `epigenome.humanpangenome.org`, `hprc-epigenome.s3.us-east-2.amazonaws.com` and `hprc-epigenome.s3.amazonaws.com` in addition to UCSC. See the [HPRC epigenome data registry](https://registry.opendata.aws/hprc-epigenome/) for source details and terms.

## Import assemblies from UCSC GenArk {#genark}

Find a versioned `GCA_` or `GCF_` accession in [UCSC GenArk](https://hgdownload.soe.ucsc.edu/hubs/). For example, import the African savanna elephant from [UCSC’s assembly hub guide](https://genome.ucsc.edu/goldenPath/help/assemblyHubHelp.html).

```sh
node genomehub.cjs genark GCA_030020305.1 ./source --cache ./genark-cache
```

A new `source` path creates a catalog containing only GenArk. With an existing source directory, the tool adds assemblies to the `genark` hub and keeps the other hubs and current default. Repeating an import preserves your edits to existing GenArk entries.

### Import a list

The ZIP includes `genark-pilot.tsv` with 100 assemblies from 100 eukaryotic species. To choose your own, save a UTF-8 text file with one versioned accession per line. You can add a display name after a tab and use lines beginning with `#` for comments.

```sh
node genomehub.cjs genark ./genark-pilot.tsv ./source --cache ./genark-cache
```

Keep the cache outside `source` and `genomes`. If interrupted, rerun the same command to reuse downloaded files. To recreate the hub in a new directory using only saved metadata, run the following command. A missing cache file stops the import. Only new accessions are downloaded. To make a complete cache for an existing collection, import the full list into a fresh source directory using `--cache`. If a cached entry is invalid, move both files for that accession out of the cache and retry.

```sh
node genomehub.cjs genark ./genark-pilot.tsv ./offline-source --offline ./genark-cache
```

### Check the imported assembly

The importer reads the public `hub.txt` and chromosome sizes. It preserves chromosome names, order and lengths, uses the hub’s `defaultPos` for the opening region when valid, and sets `twoBitURL` to the hosted sequence. The Browser loads sequence and track data directly from UCSC as needed.

[Check, build and publish](#publish) your chosen source directory. For the elephant example, open `/browser/?genome=GCA_030020305.1` on your mirror. In the pilot, the elephant opens with **Augustus predictions** between the ruler and **Simple repeats**. Check **Tracks → Annotation Tracks** for supported BigBed intervals such as assembly gaps and CpG islands.

For each new assembly, the importer opens one gene track if available. For HPRC Release 2, it first checks CAT and Liftoff genes and also opens native ONT methylation where available. The general gene priority is **RefSeq**, **NCBI GenBank**, **Ensembl** and **Augustus predictions** in that order. To add another model, open **Tracks → Annotation Tracks**, expand the assembly and click **+** beside the track under **Genes**.

The Browser can search [bigGenePred](./tracks/file-tracks.md#biggenepred) tracks when GenArk lists both the `name` index and matching Trix files. Augustus predictions in the pilot are display only. You can [add a searchable refBed](#annotation) for any assembly.

To update previously imported assemblies, import the same list into a fresh directory such as `offline-source` above. For each assembly, compare the files under `assemblies/<ID>/`. Copy the desired `Genes` entries from `annotationTracks.json` and any tracks you want visible at startup into `defaultTracks` in `genome.json`. [Check and rebuild](#publish) your original source directory.

On a mirror with the pilot list, try searching for `Panthera`. Search covers all hubs even when **Tree of Life** is selected. Open tiger (`GCF_018350195.1`) and try [searching RefSeq for `TP53`](./datahub/example_datahub.md#biggenepred-tiger).

![Genome picker with Panthera search results for tiger and lion in GenArk](./use-the-browser/img/genark-search.png)

Before public deployment, test remote availability, [CORS and byte-range requests](./tracks/file-tracks.md#configure-your-web-server-to-enable-cors) from your mirror. Review [UCSC’s conditions of use](https://genome.ucsc.edu/conditions.html) and the terms for each assembly and track. Credit [GenArk, Clawson et al. (2023)](https://doi.org/10.1186/s13059-023-03057-x) when using these resources.

## Update a gene annotation {#annotation}

Try a small change in `source/assemblies/hg38/annotationTracks.json`. Find `gencodeV50` under `Genes` and change its `label` to `GENCODE v50 (GRCh38)`. [Build the catalog](#publish). Only `hg38.json` should change.

On a test mirror, reload hg38 and search for `TP53` in **Regions**. The updated tab label confirms which catalog the Browser loaded.

![The updated GENCODE v50 (GRCh38) tab and TP53 transcripts](./use-the-browser/img/genomehub-hg38-update.png)

To add a new searchable release, follow these steps.

1. [Prepare and host the three refBed files](./tracks/searchable-refbed.md#gtf).
2. Copy the [GENCODE example](./installation.md#publish-a-new-gene-index) into the `Genes` array and update its name, label, `url` and `options.searchIndex`. Set `indexUrl` if the Tabix URL differs from the data URL plus `.tbi`. Use absolute HTTPS URLs.
3. Put the preferred indexed track first for background loading. Other indexes load when users select their tabs. To also draw the track at startup, add it to `defaultTracks` in `genome.json`.
4. [Check, build and publish](#publish) the change.

## Add a hub and an assembly {#assembly}

Starting from the built-in export, append `lab` to the list in `source/index.json`. Preserve any other hubs on your mirror.

```json
{
  "schemaVersion": 2,
  "defaultHubId": "default",
  "hubs": ["default", "t2t-pedigree", "lab"]
}
```

Create `source/hubs/lab.json`. This example shares the existing hg38 definition with Tree of Life.

```json
{
  "id": "lab",
  "label": "Lab genomes",
  "species": [
    { "name": "Example", "assemblies": ["lab_v1"] },
    { "name": "Human", "assemblies": ["hg38"] }
  ]
}
```

Create `source/assemblies/lab_v1/` with two files. This example opens with a ruler.

**`genome.json`**

```json
{ "id": "lab_v1", "defaultRegion": "contig1:10001-20000" }
```

**`chromosomes.json`**

```json
[{ "name": "contig1", "length": 2000000 }]
```

Match the IDs to the filenames and folder names, including capitalization. Choose IDs that remain distinct on case-insensitive file systems. A hub can list an assembly once. [Keep its ID stable](./installation.md#add-a-genomehub-or-a-new-assembly) for links and sessions. If chromosome names, lengths or order change, give the assembly a new ID.

## Check, build and publish {#publish}

```sh
node genomehub.cjs check ./source
node genomehub.cjs build ./source ./genomes
node genomehub.cjs verify ./genomes
```

`check` validates the files referenced by the source index offline. `build` repeats validation before updating local output, lists changed files and leaves unlisted files in place. `verify` checks the generated files. These commands leave uploads and testing remote URLs to the site maintainer.

If validation fails, the previous output stays in place. For example, `assemblies/hg38` and `annotationTracks.Genes[0]` point to the first entry of the `Genes` array in `source/assemblies/hg38/annotationTracks.json`. If the chromosome map differs from a previously generated file, use a new versioned assembly ID. Checking against earlier site-only assemblies requires keeping a copy of the published files in `genomes`.

1. On first deployment, [host the generated catalog and set `genomeCatalogUrl`](./installation.md#optional-genome-catalog) to the published `genomes/index.json`. Only the generated files in `genomes` need to be public.
2. For updates, upload the changed assembly files, then `index.json` if it changed. Keep older IDs listed for saved sessions.
3. Reload the Browser. For the annotation example, open hg38 and search for `TP53` under **Regions**. For the new hub, select **Lab genomes** or open `/browser/?genome=lab_v1`. Check the actual sequence and tracks on your mirror.

## Build the tool from source

From the EG3 repository root with [dependencies installed](./installation.md#run-the-browser-locally), run `node scripts/genomehub.mjs bundle ./genomehub.cjs`. Share this file with other maintainers to use the same validation rules.
