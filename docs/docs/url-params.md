---
sidebar_position: 5
---

# URL parameters

A link to the Browser can open a genome at a given region, with your own tracks, or restore a whole
session. The parameters follow the address of the Browser after a `?` and are separated by `&`, for
example:

`https://epigenomegateway.wustl.edu/browser/?genome=hg38&position=chr7:27100000-27250000`

| parameter | what it does | needs `genome` |
| --- | --- | --- |
| [genome](#genome) | opens a genome with its default tracks | |
| [genomeUrl](#genomeurl) | reviews a hosted GenomeHub assembly | no |
| [position](#position) | the region to show | `genome` or `genomeUrl` |
| [hub](#hub) | adds the tracks of a datahub | yes |
| [noDefaultTracks](#nodefaulttracks) | with `hub`: leaves out the default tracks | yes |
| [sessionFile](#sessionfile) | restores a session from a session file | no |
| [bundleId / bundle](#bundleid--bundle) | restores a legacy Firebase session bundle | no |
| [blob](#blob) | opens the view encoded in a **Share** link | no |
| [datahub, coordinate, …](#legacy-links-datahub-coordinate) | links made for the retired 1st-generation browser | yes |

The Browser also supports [guest session links](#guest-session-links) and [pangenome comparisons](#pangenome). A plain Browser address or an unknown `genome` opens the genome picker.

:::tip

If a value (such as the URL of a hub) itself contains `?`, `&` or `#`, encode it first, for example
with `encodeURIComponent` in JavaScript.
:::

When you reload a page opened from such a link, the Browser returns to the session that the link
created in this tab, with the changes you made since, instead of building a new one.

## genome

`?genome=hg19`

loads the hg19 genome default tracks

## genomeUrl {#genomeurl}

Use **Copy Browser link** after [exporting and hosting a GenomeHub](./genomehub.md#export-from-browser).
To build a link yourself, replace the example address with the public HTTPS URL of the exported assembly JSON.
Use the Browser address of your site or mirror.

```js
const link = new URL("https://epigenomegateway.wustl.edu/browser/");
link.searchParams.set("genomeUrl", "https://data.example.org/genomes/demo-v1/demo-v1.json");
link.searchParams.set("position", "ctgA:11-85"); // optional
```

Share `link.href`. The recipient [reviews the sources](./genomehub.md#open-hosted-assembly) before opening the assembly.
The Browser clears the link parameters on arrival. Keep the original link to share it again.

- Use a single assembly file from the Browser’s GenomeHub export. The catalog file `index.json` is for mirror settings.
- The JSON must be at most 8 MiB and allow cross-origin requests. Use a direct public URL without redirects, credentials, a query string or a fragment.
- The only optional parameter is `position`. Use 1-based inclusive coordinates within one sequence. Omitting it opens the exported region.
- Sites running v64.8.0 or earlier can use [Import JSON](./use-the-browser/pick-genome.md#import-json).

## hub

`?genome=hg19&hub=https…json`

loads hg19 default tracks plus the hub provided in the URL. Only the tracks of the hub that have `showOnHubLoad` set as `true` are displayed; the other tracks of the hub can be added later from the track table.

For a WashU hub, use a JSON or JSON5 array as described in [datahub syntax](datahub/datahub.md). In a `hub` link, relative paths for `url` and `indexUrl` resolve from the hub file, including for tracks inside a composite track.
The same applies to [`options.searchIndex`](datahub/track_properties.md#search-index) for refBed and [`options.searchTrix` and `options.searchTrixIndex`](datahub/track_properties.md#search-trix) for bigGenePred.

For a [UCSC hub](use-the-browser/tracks-menu.md#connect-a-ucsc-hub-by-url), use its HTTPS URL and the matching assembly. For example, try the following query on the browser page.

```text
?genome=hg38&hub=https%3A%2F%2Fs3.mpi-bn.mpg.de%2Fdata-tobias-ucsc%2Fhub.txt
```

Open **Tracks → Connected UCSC hubs → TOBIAS footprint prediction · hg38** to choose tracks. The genome opens with its usual default tracks. A UCSC hub link connects its track list and waits for your selection. Pasted and linked UCSC hub addresses go directly to the file host.

If the hub cannot be loaded, a message explains the problem and the genome opens with its default tracks.

### noDefaultTracks

`?genome=hg19&hub=https…json&noDefaultTracks=1`

displays the hub tracks without the default tracks of the genome.

If no track of the hub has `showOnHubLoad` set to `true`, the default tracks are displayed anyway.

## position

`?genome=hg19&position=chr1:1-1000`

This opens hg19 at `chr1:1-1000`. Use `position` with either `genome` or [`genomeUrl`](#genomeurl).

## Pangenome comparisons {#pangenome}

Use [**Share view**](./use-the-browser/apps.md#share-a-pangenome-view) in the Full browser to generate a link with `genome`, `position` and a versioned `#pangenome=` fragment. Keep the complete link together. Changing the assembly or interval can invalidate the comparison. Basic mirrors open the reference interval only.

With **Include browser tracks**, the Browser creates a [view snapshot](#blob). If you also choose custom pangenome sources, the link adds a version 2 fragment to the snapshot. These additional URLs stay out of the query string. The recipient can skip those requests. Ordinary track URLs remain part of the snapshot.

The Browser removes the fragment on arrival. Anyone with the original link can read its settings and selected URLs. Creating a comparison link uses neither a session service nor TinyURL.

## sessionFile

`?sessionFile=https://your.host/your-session.json`

loads the session in the given JSON session file: genome, region, tracks and their settings. No
`genome` parameter is needed. To create a link, [download the session JSON](use-the-browser/manage-sessions.md#download-a-session-file) and host it at a URL your recipients can read. Check for private track URLs before publishing. To open a file directly from your computer, choose [Load a session → Import by file](use-the-browser/manage-sessions.md#load-a-session) instead. If the Browser cannot load the URL, it shows a message and returns to the genome picker.

## Account sharing links

A [signed-in owner](use-the-browser/manage-sessions.md#my-sessions) can create a link with the fragment
`#shared=<id>.<shareToken>`. Anyone with the full link can open a local copy. An edit link also permits
updates. The Browser removes the fragment on opening. Keep the original link to return later.
The owner can replace or revoke it at any time.

## Guest session links

An [online guest session](use-the-browser/manage-sessions.md#save-online) uses a URL fragment of the form
`#session=<id>.<editToken>`. Anyone with the complete link can read and update the session.
It expires 90 days after creation, even if you update it. Use **Copy session link** in the session
panel to keep the complete address. The Browser removes the fragment from the address bar when it opens the link.

## bundleId / bundle

`?bundleId=your-session-bundle-id` (or the shorter `?bundle=your-session-bundle-id`)

opens a [saved session bundle](use-the-browser/manage-sessions.md#save-a-session-remotely-and-share-it)
on the site where it was saved. A site using [Firebase](installation.md#existing-firebase-deployments) can still load and save bundles.

After a site switches to the API, it can allow [temporary read-only access](installation.md#read-old-links-after-switching-to-aws). The Browser fetches only the named bundle. A `#session=` or `#shared=` link takes precedence and uses only the API. The old bundle takes precedence over `genome`, `hub`, `sessionFile` and `blob` parameters in the same URL. [Save a new copy](use-the-browser/manage-sessions.md#open-an-old-bundle-on-an-upgraded-site) to keep your changes. If legacy access is disabled or has ended, use an exported session JSON file or a full [Share link](#blob).

:::caution

A bundle ID is meant to be shared with people you trust. To publish, use a `hub` or `sessionFile`
link instead, see [Publish with the browser](contact.md).
:::

## blob

The **Full link** in [Share](use-the-browser/share-settings-help.md#share) uses `?blob=…` to encode
a copy of the current view in the URL. No separate file or saved online session is required. It omits guest edit tokens,
legacy bundle IDs, custom tracks outside the view, local files and tracks that depend on them.
The Browser host receives the URL, including track settings and addresses, when the link opens.
Recipients need access to those tracks and the same assembly. To share a hosted assembly, use [`genomeUrl`](#genomeurl).

## Legacy links (datahub, coordinate)

`?genome=mm9&datahub=https…/hub&coordinate=chr8:87120161-87587163`

Links made for the retired 1st-generation browser (`/legacy/`) keep working:
the page served at `/legacy/` sends the visitor to `/browser/` with the same
parameters, and the browser converts the legacy datahub to current tracks when
it loads.

- `datahub` (also `datahub_jsonfile`, `datahub_json`) is the URL of a legacy
  datahub file. It is converted on the fly, following the rules of the legacy
  browser:
  - a track is displayed only if it has a `mode` other than `hide`; the other
    tracks of the hub are not displayed but stay available in the track list.
    Add `forceshowall` to the URL to display every track;
  - `hammock` tracks keep their type (see [hammock](tracks/file-tracks.md#hammock)),
    `longrange` tracks are shown as arcs (`heatmap` mode as a heatmap), and
    `native_track` entries become the matching annotation tracks of the genome;
  - display settings such as `colorpositive`, `height`, `fixedscale` and `qtc`
    are mapped to track `options`;
  - metadata given as vocabulary ids is replaced by the term names, using the
    vocabularies the hub defines or links to.
- `coordinate` is the legacy name of [position](#position). Both
  `chr8:87120161-87587163` and `chr8,87120161,chr8,87587163` are accepted. A
  `coordinate_override` entry in the hub is used when the URL has none.
- `gftk` lists annotation tracks of the genome as `name,mode` pairs, for
  example `gftk=refGene,full`.

Legacy track types with no equivalent in this browser are skipped and counted
in the browser console. This includes legacy `methylc` entries: they point to
separate files for each strand and for read depth, while the
[methylC](tracks/file-tracks.md#methylc) track of this browser reads one
combined file. Legacy `session` and
`publichub` links cannot be restored, because that data only existed on the
legacy server; the genome is loaded with its default tracks and a message
explains why.

A legacy datahub replaces the default tracks of the genome, as it lists its own annotation tracks.
