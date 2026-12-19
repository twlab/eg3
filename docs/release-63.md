# EG3 v63 release checklist

Use this checklist for a WashU release. Static mirrors can keep `{}` and run without a backend. Test with public tracks and disposable sessions. Keep credentials, codes and session links out of Git and logs.

## Prepare the preview

- [ ] Record the candidate commit and check [CI](https://github.com/twlab/eg3/actions/workflows/ci.yml). Keep the previous build and each site's configuration for rollback.
- [ ] Start with the [staging configuration](../backend/README.md#connect-a-staging-browser). Enable only deployed features. For email sign-in, verify the allowed origin and sender, keep `accounts.google` off and enable `persistSignIn` only after testing the [same-origin proxy](../backend/README.md#optional-sign-in-across-reloads).
- [ ] Add `"genomeCatalogUrl": "https://washu-track-host.s3.amazonaws.com/public/eg3/genomes/index.json"` to the same top-level object. Keep the API, accounts and feature settings. For a new console installation, select **Include WashU’s published GenomeHubs** in the [configuration form](docs/aws-mirror.mdx). The [editable catalog](https://github.com/twlab/eg3-genomes) has its own [publication workflow](https://github.com/twlab/eg3-genomes/blob/main/docs/publishing.md).
- [ ] For the [Firebase transition](docs/installation.md#read-old-links-after-switching-to-aws), add `legacyBundles`. Set `readUntil` to the first UTC day **without** old-link access, one year after the planned switch. Preserve both site-specific additions when replacing the stack's generated configuration.

## Test in separate browser profiles

| Check | Expected result |
| --- | --- |
| hg38 | **Regions → GENCODE v50** finds `TP53` and opens a selected isoform. **Reference genes** still works. |
| [GenArk](docs/genomehub.md#check-the-imported-assembly) | Elephant `GCA_030020305.1` opens with display-only Augustus predictions. Tiger `GCF_018350195.1` finds `A1BG` in RefSeq. |
| Catalog outage in the preview | Block the index locally and reload. Bundled hg38 still opens. Restore the index, block just the elephant definition and check that retry works after unblocking it. |
| [Sessions](../backend/README.md#browser-staging-checks) on hg38 and GenArk | A guest link reopens and accepts updates. Email sign-in restores private saves. Test view, edit and revoked links. Check refresh if persistent sign-in is enabled. |
| Old bundle | Both `?bundle=` and `?bundleId=` open a test bundle. Only an explicit save creates a new AWS copy. No Firebase write occurs. |
| [Go Live and Collaboration](docs/use-the-browser/share-settings-help.md#go-live) | A guest presents to a read-only viewer. A signed-in host approves a second account, verifies a track edit and revokes editing. Check the same coordinate appears on the host and viewer screens after a zoom and a typed jump. End each room and check the link stops working. |
| [Share](docs/use-the-browser/share-settings-help.md#share) | A full link restores the view. If TinyURL is enabled, verify the short link and QR code using public data only. |

## Release and recover

- [ ] Before public sign-in, verify production email delivery and access settings. Use production endpoints and the correct allowed origins. Keep the [TinyURL token](docs/installation.md#optional-tinyurl-proxy) on the server.
- [ ] Publish the tested build with its matching `/browser/config.json` on both `epigenomegateway.wustl.edu` and `epigenomegateway.org`. The [S3 deploy script](../eg-browser/package.json) excludes this file. Supply it separately. A missing or invalid configuration leaves online services off.
- [ ] On each host, check `config.json` and `version.json` in a fresh tab. Recheck the picker, sign-in and session reopening. Leave Firebase permissions unchanged until older tabs and the 2022 Browser have been accounted for.
- [ ] If necessary, restore the previous build and its matching configuration. Keep the original account pool, storage and catalog available. Sessions using site-only assemblies need their definitions to reopen. Follow the [backend rollback guide](../backend/README.md#rollback-and-retirement) for service changes.
