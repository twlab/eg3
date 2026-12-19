# EG3 v64.1.0 release checklist

The [browser update](../Version.md#6410) adds on-demand assembly and track loading to [v64.0.0](../Version.md#6400). The [public catalog](https://github.com/twlab/eg3-genomes), documentation and [`@twlab/eg` 64.0.0](https://www.npmjs.com/package/@twlab/eg/v/64.0.0) have separate releases. Keep the existing account and session services. No migration or npm publish is needed.

## Prepare the candidate

- [ ] Record the reviewed commit and check [CI](https://github.com/twlab/eg3/actions/workflows/ci.yml). Use Node.js 22 and Yarn Classic with the frozen lockfile. Build the browser once and retain the same output for both hosts.
- [ ] Verify the logo shows the browser version from [eg-browser/package.json](../eg-browser/package.json) after opening a genome. Record the separate build ID from `eg-browser/dist/version.json`. A rebuild changes the ID even when the release number stays the same.
- [ ] Preview under `/browser/` using a copy of the build. Keep the original `dist/config.json` empty (`{}`). To exercise the public catalog without accounts, use the following settings in the preview copy only.

```json
{
  "genomeCatalogUrl": "https://washu-track-host.s3.amazonaws.com/public/eg3/genomes/index.json"
}
```

The [panel check](../scripts/check-panels.mjs) runs the [startup tests](../scripts/check-startup.mjs) against the compiled browser with intercepted requests. It checks version display, update prompts, keyboard navigation, docking, mobile layout, analytics consent, SNP search, GenArk and HPRC. Run it from the repository root with Chrome installed, or set `CHROME_PATH` to a Chromium executable.

```sh
yarn install --frozen-lockfile
yarn workspace eg-next build
node scripts/check-panels.mjs
yarn workspace eg3-docs build
yarn test:embed
node docs/scripts/site-embed.mjs
```

Check the build before copying it. The [asset generator](../eg-browser/scripts/genomeAssets.ts) writes one JSON file per built-in assembly under `eg-browser/dist/assets/genomes/`. This check verifies all 67 filenames against their contents.

```sh
node --input-type=module <<'NODE'
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

const folder = "eg-browser/dist/assets/genomes/";
const files = readdirSync(folder).filter(file => file.endsWith(".json"));
assert.equal(files.length, 67);
for (const file of files) {
  const bytes = readFileSync(folder + file);
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  assert.equal(file, JSON.parse(bytes).id + "-" + hash + ".json");
}
console.log("Verified", files.length, "built-in assembly files");
NODE
```

## Check the preview

Use separate browser profiles and disposable test data. Keep private links, codes and credentials out of logs and screenshots.

| Check | Expected result |
| --- | --- |
| Startup | With the browser cache disabled, open the picker in a fresh tab. The Network panel shows the catalog index. The track viewer loads after choosing a genome. A direct hg38 link loads the selected assembly. Both paths defer `3Dmol-min.js` until a 3D view opens. |
| Same-tab links | From hg38, follow `?genome=mm10` in the same tab. Only mm10 should load. Reload, open **Sessions → Switch Session**, and confirm that hg38 loads when you switch back. |
| Region and session | Open `?genome=hg38&position=chr17:7660000-7690000`, rename the local session, reload and check the same region. A full Share link opens an independent copy. |
| Genes and variants | Search hg38 for `TP53`, open a transcript and inspect its popup. Try `rs7412` on hg19 and hg38. Each shows its own assembly's location. On mm10 the SNP field is absent. |
| [GenArk](docs/use-the-browser/pick-genome.md#explore-genark) | Search for `giant panda`, open `GCF_002007445.2`, choose a `TP53` transcript and reload. The assembly and position persist. |
| [HPRC](docs/use-the-browser/pick-genome.md#hprc) | Search for `HG00438`. Open Hap 2 and check CAT genes and ONT methylation. Compare both haplotypes on hg38, then on CHM13 v2.0. Each alignment has its own tracks. Opening from the same reference preserves the single-region position. |
| Mirrors and outages | First test with `{}`. Then restore `genomeCatalogUrl`, block the catalog index and reload. In both cases, opening hg38 should fetch `/browser/assets/genomes/hg38-<hash>.json` from the same origin. Unblock the catalog and reload to recover the additional collections. |
| Embedding docs | Open the [embedding guide](https://epgg.github.io/embedding) after documentation publication. Verify its JavaScript ZIP and `@twlab/eg` 64.0.0 download. Compare the downloaded archive’s [integrity](../eg-browser/embed/RELEASING.md#verify) with `npm view @twlab/eg@64.0.0 dist.integrity`. Use the published archive for this comparison. Rebuilding the package from newer source can change its contents. In the gene explorer, switch from TP53 to EGFR and select a TP53 transcript with **Find gene**. |
| Update prompt | Simulate a changed build ID with a partly filled Remote Tracks form. Dismiss the refresh notice and check that the form is intact. |
| Online features | With [staging settings](../backend/README.md#connect-a-staging-browser), recheck email sign-in across reloads, guest and private sessions, sharing and revocation, legacy reads, TinyURL and Go Live with a follower. Follow the [service checks](release-63.md#test-in-separate-browser-profiles). Mocked tests cannot confirm email delivery or proxy behavior. |

## Publish and recover

Publish the browser separately from the documentation. A successful build alone does not update either browser host.

1. Back up each site's existing assets, page, version file and configuration outside the public web root. Preserve each host's `/browser/config.json`, including its sign-in settings, catalog URL and original [legacy read deadline](docs/installation.md#read-old-links-after-switching-to-aws). Never replace it with the empty build default or a preview configuration.
2. Follow the existing [AWS mirror procedure](release-63.md#publish-the-aws-mirror) and [WashU transfer order](release-63.md#official-sites). Copy the entire asset tree recursively, including `assets/genomes/`, and keep `3Dmol-min.js` at the browser root. Preserve the original paths. Publish `index.html` after the assets and `version.json` last. Keep older scripts, styles and genome files available for tabs opened before the update.
3. Verify one host before updating the next. Compare the 67 public JSON files at their candidate paths against the build checksums. Older hashed copies can coexist on the server. Check [WashU](https://epigenomegateway.wustl.edu/browser/) and the [AWS mirror](https://epigenomegateway.org/browser/) in fresh tabs. Compare build IDs with the candidate, open hg38, try the new picker and verify sign-in and session restoration. In a previously open tab, verify the refresh notice.
4. If the upgrade fails, stop the rollout. Restore the affected host's previous assets, configuration, page and version file. Invalidate the browser paths on CloudFront for the AWS mirror. Verify the previous build and session links. Keep the catalog, account pool and session storage in place.
