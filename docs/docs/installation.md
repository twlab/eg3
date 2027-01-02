---
sidebar_position: 6
---

# Run your own copy

Most users only need the public Browser at [https://epigenomegateway.wustl.edu/browser/](https://epigenomegateway.wustl.edu/browser/). This page is for people who want to run the Browser on their own computer or server, or use it inside their own web application.

Both [Full](#build-and-deploy) and [Basic](#basic-builds) run on a static web server. Choose Full for a general-purpose mirror. Choose Basic for a smaller distribution if your users only need standard tracks. To put a gene panel on an existing page, see [Embed the Browser](embedding.md).

## Download a tested browser {#download}

1. Open the [latest GitHub Release](https://github.com/twlab/eg3/releases/latest) and expand **Assets**. Choose the Full ZIP (`eg3-browser-<version>-<build>.zip`) or [Basic](#basic-builds) ZIP (`eg3-browser-basic-<version>-<build>.zip`). Download the matching `.sha256` file as well. The separate **Source code** archives are for building from source.
2. Save the pair together, keeping both filenames unchanged. In that folder, run `shasum -a 256 -c FILENAME.sha256` on macOS or `sha256sum -c FILENAME.sha256` on Linux. Replace `FILENAME.sha256` with the checksum filename. Continue only if the ZIP reports `OK`.
3. Extract the ZIP and [serve the included browser directory](#serve). These builds are ready to use without Node.js or Yarn.

For an interactive panel inside an existing site, use [@twlab/eg on npm](https://www.npmjs.com/package/@twlab/eg) and the [embedding guide](embedding.md). The npm package has its own version numbers.

## Run the Browser locally

Use [Node.js](https://nodejs.org/) 22.x (at least 22.12) and [Yarn Classic](https://classic.yarnpkg.com/) 1.22.22. Run `corepack enable` if Yarn is missing. All three workspaces share one lockfile.

```sh
git clone https://github.com/twlab/eg3.git
cd eg3
yarn install --frozen-lockfile
yarn doctor
yarn dev
```

Open the address printed in the terminal, usually [http://localhost:5173/browser/](http://localhost:5173/browser/). You can run the default Browser without cloud credentials or a local backend.

If setup fails, run `node scripts/dev/doctor.mjs` from the repository root. It checks the Node and Yarn versions and looks for missing direct dependencies. It also lists optional tools for [running tests](#run-the-tests).

The repository includes the web application in `eg-browser`, the track renderer in `eg-tracks` and this guide in `docs`. Start the Browser from the root while editing either the application or the renderer.

## Build and deploy

The **Full** mirror includes [Apps → Pangenome](use-the-browser/apps.md#pangenome). It loads the [3D viewer](tracks/3d.md) and the [animation renderer](tracks/dynamic-tracks.md) when their respective tracks open. The [movie encoder](use-the-browser/apps.md#export-movie) loads when a user requests a download.

From a Git checkout with dependencies installed, run one of these commands at the **repository root**. Keep the default `eg-browser/public/config.json` set to `{}` while packaging. Both commands build locally.

| Build | Command | Mirror ZIP in `dist/` |
| --- | --- | --- |
| Full | `yarn package:browser` | `eg3-browser-<version>-<build>.zip` |
| Basic | `yarn package:browser --basic` | `eg3-browser-basic-<version>-<build>.zip` |

### Serve the browser directory {#serve}

1. [Verify and extract the ZIP](#download) if needed. Both archives contain a `browser/` directory. For a local test, run `python3 -m http.server 8000 --bind 127.0.0.1` from its **parent directory** and visit [hg38 in the local mirror](http://localhost:8000/browser/?genome=hg38).
2. Serve the extracted directory at `/browser/` on your web server. The base path is set in `eg-browser/vite.config.ts`. Copy the entire directory, including `assets/genomes/` and all JavaScript and CSS files. Full also ships `3Dmol-min.js` and `movie-notices.txt`.
3. Keep the site's [`/browser/config.json`](#optional-settings) when upgrading or switching editions. Both ZIPs omit this file. Publish assets before replacing `index.html` and keep old assets available for open tabs. The Browser checks `version.json` periodically and offers to reload when a new build appears.

To check a deployed mirror, open `/browser/version.json`. Starting with v64.3.0, `release` is the number shown in the browser header and `edition` is `full` or `basic`. The `version` field is the build ID in the ZIP filename. Rebuilding the same release generates a new ID, which triggers a refresh notice in open tabs.

To build Full without packaging, run `yarn build` in `eg-browser/`. The output in `eg-browser/dist/` includes a default `config.json`. Preserve the server’s own copy when deploying from that directory.

### Verify the pangenome viewer

In Full, keep the SQLite WebAssembly file and worker in `assets/`. Serve `.wasm` as `application/wasm`. Open **hg38 → Apps → Pangenome**. The **MICB** example under **Try HPRC release 1** uses bundled graph data. **Open at MICB** under **HPRC release 2** requests byte ranges directly from the public HPRC graph and WashU path index.

For donor measurements, configure a [catalog](#optional-settings) with the [HPRC assembly collection](genomehub.md#hprc). The graph can open without it. The [PTPRN2 example](use-the-browser/apps.md#compare-cpgs-across-an-alu-insertion) checks both the catalog and access to the native tracks.

## Basic builds

**Basic** leaves out the pangenome viewer, 3D viewer, dynamic tracks and movie export. A shared graph link opens its reference region and explains that the graph needs Full. For a mixed hub or session, Basic shows the ordinary tracks and names the rows that need Full. It skips downloading the unavailable tracks' data and keeps their definitions when you edit visible rows. Reopen the session in Full to display them.

Both editions validate custom genomes in the browser. The build generates the validation code from the genome schema. Updating a genome in a remote catalog or a public data hub requires no browser rebuild. A change to the schema itself requires a new build.

Basic is a build choice. To add these features later, deploy the Full ZIP using the same steps above. You can build both editions side by side. The Basic mirror writes to `eg-browser/dist-basic/` and leaves `eg-browser/dist/` intact.

If you also need the [Basic JavaScript viewer](embedding.md#basic-javascript-viewer) for a separate web page, build both Basic archives at once from the repository root.

```sh
yarn package:basic
```

This creates the Basic mirror ZIP and `dist/eg3-embed-basic.zip`. Each archive works independently. The viewer uses the same `createBrowser` API as the standard JavaScript viewer.

## Optional settings

A static mirror needs no backend. The default `eg-browser/public/config.json` contains `{}`. The Browser saves sessions locally and supports switching sessions, importing session JSON, downloading sessions and datahubs, and sharing [full links](use-the-browser/share-settings-help.md#share). Tracks and hubs still load from their configured sources.

The standalone Browser reads `config.json` next to `index.html` once per page load. A missing file, invalid JSON or a three-second timeout leaves remote features off. To change settings, replace `/browser/config.json` on your server and reload the page. The repository's `yarn deploy` command excludes this file, so upload it separately. Embedded React viewers use local defaults.

Anyone can read this file and the values bundled into the frontend. Keep private credentials on your server. The settings control which features appear in the Browser. Enforce access permissions on the service itself.

### Optional genome catalog

A mirror can organize assemblies into GenomeHubs, add new assemblies and update the 67 built-in genomes without rebuilding the Browser. The catalog is independent of sign-in and online sessions. Leave `genomeCatalogUrl` unset to use the bundled definitions.

To use the [WashU catalog](https://github.com/twlab/eg3-genomes), add the following line inside your existing `config.json` object. Keep the other settings and separate JSON properties with commas. The [AWS mirror form](./aws-mirror.mdx) can include this setting when you download a new configuration.

```text
"genomeCatalogUrl": "https://washu-track-host.s3.amazonaws.com/public/eg3/genomes/index.json"
```

WashU publishes updates to Tree of Life, T2T Pedigree and GenArk through [its catalog workflow](https://github.com/twlab/eg3-genomes/blob/main/docs/publishing.md). Reload the Browser to pick up changes. Sessions on catalog-only assemblies depend on that catalog. Hosting your own copy gives you control over which releases reach your users.

If you host your own catalog, also copy the [ENCODE collection files](https://github.com/twlab/eg3-genomes/blob/main/docs/encode.md) for supported assemblies alongside the index. For example, **Tracks → ENCODE → ChIP signals** on hg38 reads `hg38/collections/encode-chip.json` relative to the catalog URL. The genome exporter below only creates assembly definitions and an index. With no catalog URL, ENCODE uses WashU's hosted lists. [4DN](./use-the-browser/tracks-menu.md#encode-and-4dn) reads the IGV lists directly.

A version 2 hub can enable [on-demand UCSC GenArk search](./genomehub.md#genark-directory) with `"ucscGenArk": true`. This adds an **Explore UCSC GenArk** button. The directory loads only when a user explores it or opens a directory-only assembly. Add [HPRC sample pairs](./genomehub.md#hprc) to the same hub to enable the **HPRC Pangenome** collection and optional epigenome comparisons. Mirror operators can omit both fields to use only the curated catalog.

For a dedicated mirror with one custom assembly, [export a GenomeHub in the Browser](./genomehub.md#export-from-browser). Upload the extracted files and use **Copy setting** for the catalog address. A configured assembly with `publicFasta` connects to its public reference when opened.

For regular updates to your own catalog, [download the GenomeHub tools](./genomehub.md) to edit hubs, chromosomes and annotation tracks in separate files. You can start with your existing catalog or export the built-in assemblies. The tools package needs only Node.js 22. Once you have the generated `genomes` directory, continue at step 2 below.

1. From the repository root after installing dependencies, run the [exporter](https://github.com/twlab/eg3/blob/main/scripts/export-genomes.mjs) with a new destination directory.

    ```sh
    node scripts/export-genomes.mjs ./genomes > genome-report.tsv
    ```

    The exporter checks each definition against the loader and compares the original coordinates, tracks and search sources. The directory contains one JSON file per assembly and a small `index.json` for the picker. The report lists sizes, track counts and search tabs. The command only writes local files.

2. Host the directory on a trusted HTTPS server, such as an S3 bucket or CDN. Keep assembly filenames case-sensitive, including `hg38.json`. Upload the assembly files before `index.json`. Allow anonymous GET requests from your Browser origin with CORS. Restrict writes to your site maintainers. Serve JSON as `application/json` and use `Cache-Control: no-cache` with an ETag so the server can revalidate unchanged files. If using a CDN, ensure it revalidates changes at the origin.

3. Add this property to the mirror's existing `/browser/config.json`, substituting your public URL. Keep any other settings.

    ```json
    {
      "genomeCatalogUrl": "https://data.example.org/eg3/genomes/index.json"
    }
    ```

    For a self-contained mirror, place the `genomes` directory beside `config.json` and use `"genomeCatalogUrl": "./genomes/index.json"`. This also works over HTTP on localhost. Use HTTPS on a public site.

4. Reload the Browser. Check the Network panel for `index.json`, then open hg38 and look for `hg38.json`. The Browser loads each selected primary assembly once per page and revalidates the URLs on a page reload. Searching and listing saved sessions do not fetch all the genome files. The decoded limit is 8 MiB per file, with a five-second timeout per request.

The picker reads the site index at startup. Opening an assembly then fetches its JSON file. For a built-in assembly, the Browser checks the chromosome names, lengths and order against a fingerprint generated at build time. On HTTPS sites this check needs no second genome download. HTTP mirrors without Web Crypto use the local chromosome map for comparison.

If the index fails, the Browser uses its built-in picker. If a built-in assembly file is missing or incompatible, the Browser loads just that assembly from `assets/genomes/`. The build generates these fallback files automatically, so a static mirror needs no separate upload to S3. A new assembly with an invalid or missing file displays an error and offers a retry.

#### Add a GenomeHub or a new assembly

The version 2 picker index lists GenomeHubs. Each hub has a stable ID, a display label and a list of species. One assembly can appear in several hubs and always uses the same file. The **hub ID** identifies a collection. The **assembly ID** is the case-sensitive name used by direct links, sessions and Go Live.

Here is a small standalone `index.json`. When extending an exported catalog, append a hub to its existing `hubs` array to keep the current choices.

```json
{
  "schemaVersion": 2,
  "defaultHubId": "default",
  "hubs": [
    {
      "id": "default",
      "label": "Tree of Life",
      "species": [
        { "name": "Human", "scientificName": "Homo sapiens", "assemblies": ["hg38"] }
      ]
    },
    {
      "id": "lab",
      "label": "Lab genomes",
      "species": [
        { "name": "Example", "assemblies": ["lab_v1"] },
        { "name": "Human", "assemblies": ["hg38"] }
      ]
    }
  ]
}
```

Place the exported `hg38.json` and a file named `lab_v1.json` next to the index. This minimal example opens with a ruler.

```json
{
  "id": "lab_v1",
  "chromosomes": [{ "name": "contig1", "length": 2000000 }],
  "defaultRegion": "contig1:10001-20000"
}
```

- Use one assembly ID per coordinate system. Keep chromosome names, lengths and order stable. Assign a new versioned ID if they change. Existing built-in definitions are checked against the bundled chromosome map.
- Start IDs with a letter or digit. They can contain letters, numbers, underscores, dots and hyphens, up to 128 characters. Reserve `index`, `CUSTOM_GENOMES` and JavaScript prototype names. A hub may list each assembly once. Choose a unique hub ID and set `defaultHubId` to one of the hubs. If omitted, the first hub is the default.
- Species require `name` and `assemblies`. Optionally add `scientificName` for search, `logoUrl` for the image and `color` for its text. The assembly file can include `twoBitURL`, `cytobands`, `defaultTracks`, `annotationTracks`, `publicHubList` and `publicHubData`. Use absolute HTTPS resource URLs.
- Before publishing, run the offline check from the repository root. It reads the index and all referenced definitions without contacting the linked data servers.

```sh
node scripts/export-genomes.mjs --check ./genomes
```

Publish the genome files first and the index last. Reload the page and try `?genome=lab_v1` or search for `lab_v1` in the [genome picker](use-the-browser/pick-genome.md#genome-collections). Test the actual sequence and track URLs separately. For sharing, the receiving site must know the assembly ID. Keep older IDs available for saved views. Direct links can select listed IDs or built-in genomes. They cannot supply a replacement assembly URL.

The previous version 1 index still works with its two original collection keys and all built-in assemblies. The site catalog applies to the standalone Browser. Personal uploads remain local. Comparison menus use the available local definitions for secondary assemblies.

#### Publish a new gene index

If you use the GenomeHub tools, [edit the source annotation file and rebuild the catalog](./genomehub.md#annotation). The following instructions also work for mirrors that maintain their published JSON files directly.

Upload the matching refBed, Tabix index and name index first. Prefer versioned data URLs. In `hg38.json`, update the appropriate entry under `annotationTracks.Genes`. For example, the GENCODE v50 entry uses the following URLs.

```json
{
  "type": "refbed",
  "name": "gencodeV50",
  "label": "GENCODE v50",
  "url": "https://washu-track-host.s3.amazonaws.com/public/hg38/gencode/v50/gencode.v50.annotation.refbed.gz",
  "options": {
    "searchIndex": "https://washu-track-host.s3.amazonaws.com/public/hg38/gencode/v50/gencode.v50.annotation.refbed.gz.names.tsv.gz"
  }
}
```

Keep the other track settings. `options.searchIndex` declares the name index. `indexUrl` identifies a separate Tabix coordinate index if needed. Uploading a new name index alone leaves an existing unindexed track unchanged. Place the preferred indexed track first to preload it. Other indexes load when their search tab is selected. A user can also add a remote refBed with its name index explicitly in the current view.

Replace **only** `hg38.json` and reload the page. Existing sessions keep their displayed tracks and coordinates while the annotation menu and gene search use the refreshed catalog. Edit `defaultTracks` and `defaultRegion` for new views. Use complete definitions with absolute HTTPS resource URLs. Keep the assembly ID, chromosome names, lengths and order unchanged.

To roll back, restore the previous JSON file or remove `genomeCatalogUrl` and reload. Sessions for site-only assemblies require the appropriate catalog to reopen.

### Online sessions

To offer [guest sessions](use-the-browser/manage-sessions.md#save-online), deploy the [optional AWS backend](https://github.com/twlab/eg3/tree/main/backend) with `EnableSessions=true`. Use your stack's HTTPS `ApiUrl` output in `config.json`. Anyone with a guest link can read and update that session for 90 days from creation.

```json
{
  "apiUrl": "https://api.example.org",
  "sessionProvider": "api",
  "features": { "remoteSessions": true }
}
```

Serve the API on a separate origin, such as the API Gateway URL. Set `AllowedOrigins` on the stack to the exact HTTPS origins of the mirrors you serve, without paths or trailing slashes. The service checks the `Origin` header even on reads, and browsers can omit it for same-origin requests.

The Browser uses the API by default when both `apiUrl` and `features.remoteSessions` are set as above. Each site has one online save destination. Existing data stays with the original service. You can [keep old links working temporarily](#read-old-links-after-switching-to-aws) or export Firebase sessions as JSON.

### Optional accounts

**New mirror?** Use the [AWS console guide and downloadable template](./aws-mirror.mdx) to set up email sign-in and guest sessions without a command line. The stack generates the complete `config.json` for your server.

The following settings are for a manually configured backend. Sign-in requires the online session API. Enable `EnableAccounts` in the [AWS stack](https://github.com/twlab/eg3/tree/main/backend#optional-account-setup) and register your mirror's exact HTTPS address, including its trailing slash. Use the stack outputs `ApiUrl`, `CognitoIssuer`, `CognitoDomain` and `CognitoClientId` in place of the examples below.

```json
{
  "apiUrl": "https://api.example.org",
  "sessionProvider": "api",
  "features": { "remoteSessions": true, "accounts": true },
  "accounts": {
    "issuer": "https://cognito-idp.us-east-1.amazonaws.com/us-east-1_Example",
    "domain": "https://eg3-example.auth.us-east-1.amazoncognito.com",
    "clientId": "example123",
    "google": false
  }
}
```

Email sign-in uses one-time codes. Set `accounts.google` to `true` only after configuring Google in Cognito. Keep the Google client secret out of `config.json`. Register only trusted mirrors. A mirror receiving a sign-in can access that user's saved views.

For sign-in across reloads and tabs, configure the [optional same-origin sign-in proxy](https://github.com/twlab/eg3/blob/main/backend/README.md#optional-sign-in-across-reloads) and set `accounts.persistSignIn` to `true`. This keeps users signed in for up to 24 hours. Leave the setting out on static mirrors without that proxy. They can still use email sign-in for the current page.

Omitting `features.accounts` keeps the 90-day guest workflow. If sign-in is enabled, users can still browse and save as guests, or [sign in to manage private sessions](use-the-browser/manage-sessions.md#my-sessions). For temporary shutdown, disable the feature on the site and use `EnableAccountRoutes=false` on the stack to preserve the user pool.

### Go Live

[Go Live](./use-the-browser/share-settings-help.md#go-live) lets guests and signed-in users present for up to four hours. Anyone with the viewer link can follow. The presentation closes after 30 minutes without contact from the presenter tab. Go Live is off by default and requires the standalone Browser with API sessions enabled. Accounts are optional.

- **AWS console installation.** Follow [Optional changes later](./aws-mirror.mdx#optional-changes-later) to update your existing stack and publish its new **BrowserConfig**.
- **Manual installation.** Set `EnableSessions=true` and `EnableLive=true` on the stack. A guest-only SAM installation provides a **BrowserConfig** output you can save as `config.json`. A site with accounts can add `"goLive": true` to the existing `features` object and keep all other settings.

To offer [shared track editing](./use-the-browser/share-settings-help.md#collaborate-on-tracks), enable accounts and Go Live on the same mirror. Update the stack before publishing the new Browser so it has the [authenticated collaboration route](https://github.com/twlab/eg3/blob/main/backend/README.md#shared-track-editing). Test the host and editor roles with two distinct accounts. A guest-only mirror still supports presentations.

Each active viewer checks for updates about every two seconds. Review [request limits and costs](https://github.com/twlab/eg3/blob/main/backend/README.md#limits-and-retention) before inviting an audience. To disable the service, end presentations, turn off `features.goLive` and update the same stack with `EnableLive=false`. Changing only the site file leaves the API running.

### Existing Firebase deployments

To continue using session bundles in a Firebase Realtime Database, publish this `config.json` when upgrading.

```json
{
  "sessionProvider": "firebase",
  "features": { "remoteSessions": true }
}
```

Keep your project's existing web app settings in `eg-browser/.env`. Vite reads these at startup or build time, so rebuild after changing them.

```sh
VITE_FIREBASE_KEY=...
VITE_FIREBASE_DOMAIN=...
VITE_FIREBASE_DATABASE=...
VITE_FIREBASE_STORAGE_BUCKET=...
```

Saving to Firebase requires both the runtime opt-in and a build with a Firebase key and HTTPS database URL. A site that keeps this configuration continues to load and save bundles as before.

### Read old links after switching to AWS

If you already have Firebase bundles, you can let users open their [old links](use-the-browser/manage-sessions.md#open-an-old-bundle-on-an-upgraded-site) for a transition period. There is no bulk import. Existing tabs keep using the settings they loaded. Leave the current browser and Firebase permissions in place while you verify AWS saves on a test site.

Add `legacyBundles` to **your own API configuration** after downloading it. Keep any other settings such as `accounts`, Go Live and TinyURL. A minimal guest example follows.

```json
{
  "apiUrl": "https://api.example.org",
  "sessionProvider": "api",
  "features": { "remoteSessions": true },
  "legacyBundles": {
    "databaseUrl": "https://your-database.firebaseio.com",
    "readUntil": "2028-01-01"
  }
}
```

1. Copy the HTTPS **database root URL** from your Firebase Realtime Database console. The Browser accepts [Firebase database domains](https://firebase.google.com/docs/database/locations) only. Leave out paths, keys, credentials and query parameters. The old database must already allow a browser to [read an individual bundle](https://firebase.google.com/docs/database/rest/retrieve-data) without signing in. Keep collection listing disabled. If reads are denied, use exported JSON. Do not open the database to work around a permission error.
2. Set `readUntil` to the **first day without old link access**, in UTC. For a one-year transition starting January 1, 2027, use January 1, 2028 as shown above. This date applies to the whole site. It does not change saved data or permissions.
3. On your test site, try both `?bundle=` and `?bundleId=` with a non-sensitive test bundle. Check that opening the link sends a single GET to `/sessions/<id>.json`. Test guest and private saves, then reopen each new link or account session. A missing bundle or a failed AWS save must never result in a request to the other service.
4. Publish the new Browser and matching configuration together when ready. Keep copies of the previous build and configuration for rollback. Reapply your site-specific `legacyBundles` setting each time you replace `config.json` from the AWS outputs.
5. Before the deadline, remind users to save views they need and update any published links. Remove `legacyBundles` to turn off old lookups on the next reload. New online saves and existing AWS links continue to work.

:::caution
The new Browser only reads from Firebase in API mode. A cutoff checked in the browser cannot enforce [Firebase security rules](https://firebase.google.com/docs/database/security/core-syntax). Inventory other clients before changing rules. Older tabs and the 2022 Browser may still save to the same database path. A parent rule granting writes also applies to child paths. Plan changes to database permissions separately.
:::

### Optional TinyURL proxy

The [AWS backend](https://github.com/twlab/eg3/tree/main/backend) also includes a TinyURL proxy. Revoke any token previously included in a browser build. Store a new token in AWS Secrets Manager, supply its `TinyUrlSecretArn` to the stack and match `BrowserPath` to the mirror's path. Configure the mirror origin as described under [Online sessions](#online-sessions).

To enable shortening alone, use the following settings. To combine it with either session provider, add `"tinyUrl": true` to that provider's `features` object and include the HTTPS `apiUrl` in the same file.

```json
{
  "apiUrl": "https://api.example.org",
  "features": { "tinyUrl": true }
}
```

When a user clicks **Create TinyURL** or requests a new short link with **Create QR code** in **Share**, the Browser sends `POST /short-links` under the configured base URL with a JSON body of `{"url":"<full view link>"}`. The proxy keeps the TinyURL token on the server and returns JSON such as `{"shortUrl":"https://tiny.one/example"}`. The Browser accepts HTTPS links on `tiny.one` or `tinyurl.com`. The supplied proxy accepts full `?blob=` links for the calling site and rejects guest session links. Users can still copy a full link if shortening is unavailable.

### Links to the retired 1st-generation browser

Links published for the 1st-generation browser use the path `/legacy/`. To keep them working on your server, send requests for `/legacy/` to `/browser/` with the same parameters. Either add a redirect rule to your web server or proxy, or serve the file `legacy-redirect.html` (part of every build) as the index page of `/legacy/`. The Browser then converts the legacy parameters itself, see [legacy links](url-params.md#legacy-links-datahub-coordinate).

## Use the Browser in your own web application

For a public locus, paste the [HTML iframe](embedding.md#html-iframe) into your page. For an interactive viewer inside your application, install the package in your project directory.

```sh
npm install @twlab/eg
```

You can also [install the downloaded tarball](embedding.md#install-the-package) or [download the standalone JavaScript viewer](embedding.md#without-a-bundler). None of these options require hosting a copy of the Browser or running a session backend.

| Choose this for | Import | Styles |
| --- | --- | --- |
| [JavaScript with your own controls](embedding.md#with-a-bundler) | `import { createBrowser } from "@twlab/eg/embed"` | Included |
| [React gene panel](embedding.md#gene-panel) | `import { GenomeViewer } from "@twlab/eg/viewer"` | Included |
| [React Browser with menus](embedding.md#full-browser) | `import { GenomeHub } from "@twlab/eg/browser"` | `import "@twlab/eg/style.css"` |

The React components use the host application's React and React DOM (18 or 19). For a working project, see the [example application](https://github.com/twlab/embed-eg3).

### Existing React installations on 62.0.2

:::warning
`wuepgg` 62.0.2 may forward failed BigWig requests, including query parameters, to a proxy. Avoid private or signed URLs on this version.
:::

To migrate, install `@twlab/eg`, replace your `wuepgg` imports and remove the old stylesheet import. For the full Browser, use both imports below. The package root also exports `GenomeHub` and `GenomeViewer`.

```jsx
"use client";

import { GenomeHub } from "@twlab/eg/browser";
import "@twlab/eg/style.css";

const tracks = [
  { type: "ruler", name: "Ruler" },
  { type: "geneAnnotation", name: "refGene", genome: "hg19" },
];

export default function Browser() {
  return (
    <GenomeHub
      genomeName="hg19"
      viewRegion="chr7:27053397-27373765"
      tracks={tracks}
      height={600}
      showGenomeNavigator={true}
      showNavBar={true}
      showToolBar={true}
    />
  );
}
```

Check that the browser opens the expected position, displays the same tracks and handles a region change. Once all imports have moved, run `npm uninstall wuepgg`.

**Review storage before upgrading.** Each embed now starts with independent in-memory state by default. To save sessions on your site's origin, set `storeConfig={{ storeId: "genome-1", enablePersistence: true }}`. Use a distinct ID for each independent persistent viewer. Persistence can store track URLs on the visitor's device.

### Full Browser properties

These settings apply to `GenomeHub`. The lightweight React component uses the [JavaScript viewer options](embedding.md#choose-tracks-and-assemblies).

| Property | Description |
| --- | --- |
| `storeConfig` | Reusing a `storeId` shares state between instances with the same persistence setting. Set `enablePersistence: true` to store local sessions. |
| `genomeName` | Genome assembly to load, for example `"hg38"` or `"mm10"`. |
| `viewRegion` | Region to display, for example `"chr7:27053397-27373765"`. The legacy object form `{ genomeCoordinate: "chr7:27053397-27373765" }` also works. |
| `tracks` | Tracks to display, written the same way as tracks in a [datahub](datahub/datahub.md). |
| `dataHub` | A remote JSON or JSON5 hub. Tracks marked `showOnHubLoad` appear alongside inline tracks. |
| `showGenomeNavigator`, `showNavBar`, `showToolBar` | Show the genome navigator, the navigation bar and the toolbar. |
| `showDisclosure` | Show or hide the credits and Terms of Use footer. Set it explicitly for consistent behavior across versions. |
| `width`, `height` | Size of the component in pixels. |
| `darkMode` | Use the dark theme. |
| `onSessionUpdate` | Function called whenever the session changes (title, view region or tracks), with the session data, or `null` when no session is active. |

### Search, resizing and remote tracks in an embed

Set `showNavBar={true}` and click the coordinate field to search by gene on an assembly with a configured gene source. Select a name and then an isoform to jump to its region.

For a responsive embed, omit `width` and size the parent container. The browser follows changes to that container even when the window size stays the same.

#### Loading a hub with @twlab/eg {#loading-a-hub-in-the-source-build}

Download the [GENCODE v50 example hub](datahub/example_datahub.md#searchable-gencode-v50-on-hg38) and serve it at `/hubs/gencode-v50-hg38.json` on your site. The Browser loads the hub next to the ruler and follows the width of its parent.

```jsx
<GenomeHub
  storeConfig={{ storeId: "genes", enablePersistence: false }}
  genomeName="hg38"
  viewRegion="chr17:7660000-7690000"
  tracks={[{ type: "ruler", name: "Ruler" }]}
  dataHub="/hubs/gencode-v50-hg38.json"
  showNavBar={true}
/>
```

- Omit `tracks` to display just the hub. Set `"showOnHubLoad": true` on each track to show at startup. To add another track, open **Tracks → Remote Tracks → Available Tracks** and click the count in the table.
- Use a JSON or JSON5 array. Relative paths for data files, coordinate indexes and gene search indexes resolve from the hub file. The [file host](tracks/file-tracks.md#configure-your-web-server-to-enable-cors) must allow your site to read them.
- Changing `dataHub` cancels the previous request. A failed request leaves the inline tracks available and shows **Retry**. The alias `dataHubUrl` also works. If both are supplied, `dataHub` takes precedence.
- Omit `storeId` for independent in-memory views. An explicitly configured viewer ignores the host page’s query parameters. A standalone browser link uses [`?genome=…&hub=…`](url-params.md#hub).

#### Loading a hub with wuepgg 62.0.2

If you still maintain an old `wuepgg` integration, fetch the hub in your app and pass the resulting array as `tracks` when mounting `GenomeHub`. This example expects a flat array of track definitions with absolute file and index URLs. To display only the rows marked for startup, filter the array with `tracks.filter(track => track.showOnHubLoad)`.

```js
async function loadTracks(hubUrl) {
  const response = await fetch(hubUrl);
  if (!response.ok) throw new Error(`Hub request failed (HTTP ${response.status})`);
  const tracks = await response.json();
  if (!Array.isArray(tracks)) throw new Error("Expected a JSON array of tracks");
  return tracks;
}
```

If a file path is relative, resolve it against the hub URL first, for example with `new URL(track.url, hubUrl).href`. Do the same for any relative `indexUrl`. See [file hosting requirements](tracks/file-tracks.md#configure-your-web-server-to-enable-cors).

The [legacy package description](https://www.npmjs.com/package/wuepgg) covers `wuepgg`. For current examples, see the [embedding guide](embedding.md).

## Run the tests

Run `yarn test` from the repository root for the developer command, browser and track unit tests. To focus on one feature, pass part of a test filename to the corresponding workspace command.

```sh
yarn test:browser pickerCollections
yarn test:tracks GeneSearchBoxBase
```

For an interactive feature, run `yarn test:ui` to build Full and check startup in Chrome. Run `yarn test:ui --list` for the available groups. For example, to check the toolbar and settings together, then repeat just the settings check on the same build, run

```sh
yarn test:ui tools settings
yarn test:ui --reuse settings
```

After changing browser code, omit `--reuse` to rebuild. Run `yarn test:ui all` for every Full feature group, including the downloadable genome examples. Set `CHROME_PATH` for a custom Chrome location. The `plots`, `indexed-annotations` and `vcf` groups also require Python 3 with `pysam`. Set `PYTHON` to the interpreter path if needed.

The [CI checklist](https://github.com/twlab/eg3#continuous-integration) covers the other tests, including Basic, embedding, benchmarks and release ZIPs.

## Build this documentation

The documentation is a [Docusaurus](https://docusaurus.io/) site in the `docs` folder. From that folder:

```sh
yarn start      # preview at http://localhost:3000 while editing
yarn build      # build the static site into docs/build
```
