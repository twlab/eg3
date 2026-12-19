# EG3 v64 release checklist

This is a browser-only upgrade from v63. [Release notes](../Version.md#6400) cover the user-facing changes. The [public catalog](https://github.com/twlab/eg3-genomes), documentation site and npm package publish separately. No session migration, infrastructure change or npm release is needed for this browser update.

## Prepare the candidate

- [ ] Record the reviewed commit and check [CI](https://github.com/twlab/eg3/actions/workflows/ci.yml). Use Node.js 22 and Yarn Classic with the frozen lockfile. Build the browser once and retain the same output for both hosts.
- [ ] Verify the logo shows the browser version from [eg-browser/package.json](../eg-browser/package.json) after opening a genome. Record the separate build ID from `eg-browser/dist/version.json`. A rebuild changes the ID even when the release number stays the same.
- [ ] Preview under `/browser/` using a copy of the build. Keep the original `dist/config.json` empty (`{}`). To exercise the public catalog without accounts, use the following settings in the preview copy only.

```json
{
  "genomeCatalogUrl": "https://washu-track-host.s3.amazonaws.com/public/eg3/genomes/index.json"
}
```

The [panel check](../scripts/check-panels.mjs) uses a compiled browser and intercepted requests. It checks version display, update prompts, keyboard navigation, docking, mobile layout, analytics consent, SNP search, GenArk and HPRC. Run it from the repository root with Chrome installed, or set `CHROME_PATH` to a Chromium executable.

```sh
yarn install --frozen-lockfile
yarn workspace eg-next build
node scripts/check-panels.mjs
yarn workspace eg3-docs build
yarn test:embed
```

## Check the preview

Use separate browser profiles and disposable test data. Keep private links, codes and credentials out of logs and screenshots.

| Check | Expected result |
| --- | --- |
| Region and session | Open `?genome=hg38&position=chr17:7660000-7690000`, rename the local session, reload and check the same region. A full Share link opens an independent copy. |
| Genes and variants | Search hg38 for `TP53`, open a transcript and inspect its popup. Try `rs7412` on hg19 and hg38. Each shows its own assembly's location. On mm10 the SNP field is absent. |
| [GenArk](docs/use-the-browser/pick-genome.md#explore-genark) | Search for `giant panda`, open `GCF_002007445.2`, choose a `TP53` transcript and reload. The assembly and position persist. |
| [HPRC](docs/use-the-browser/pick-genome.md#hprc) | Search for `HG00438`. Open Hap 2 and check CAT genes and ONT methylation. Compare both haplotypes on hg38, then on CHM13 v2.0. Each alignment has its own tracks. Opening from the same reference preserves the single-region position. |
| Mirrors and outages | Test with `{}`, then with a simulated catalog failure. Bundled hg38 remains available. Restore the catalog and reload to recover the additional collections. |
| Update prompt | Simulate a changed build ID with a partly filled Remote Tracks form. Dismiss the refresh notice and check that the form is intact. |
| Online features | With [staging settings](../backend/README.md#connect-a-staging-browser), recheck email sign-in across reloads, guest and private sessions, sharing and revocation, legacy reads, TinyURL and Go Live with a follower. Follow the [service checks](release-63.md#test-in-separate-browser-profiles). Mocked tests cannot confirm email delivery or proxy behavior. |

## Publish and recover

Deployment is a separate step. Merging the release PR runs CI only.

1. Back up each site's existing assets, page, version file and configuration outside the public web root. Preserve each host's `/browser/config.json`, including its sign-in settings, catalog URL and original [legacy read deadline](docs/installation.md#read-old-links-after-switching-to-aws). Never replace it with the empty build default or a preview configuration.
2. Follow the existing [AWS mirror procedure](release-63.md#publish-the-aws-mirror) and [WashU transfer order](release-63.md#official-sites). Publish assets before `index.html` and publish `version.json` last. Retain older chunks for open tabs. Verify one host before proceeding to the other.
3. Check [WashU](https://epigenomegateway.wustl.edu/browser/) and the [AWS mirror](https://epigenomegateway.org/browser/) in fresh tabs. Compare build IDs with the candidate, open hg38, try the new picker and verify sign-in and session restoration. In a previously open tab, verify the refresh notice.
4. If the upgrade fails, stop the rollout. Restore the affected host's previous assets, configuration, page and version file. Invalidate the browser paths on CloudFront for the AWS mirror. Verify the previous build and session links. Keep the catalog, account pool and session storage in place.
