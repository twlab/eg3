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
- [ ] Publish the tested build with its matching `/browser/config.json` on both `epigenomegateway.wustl.edu` and `epigenomegateway.org`. Supply this file separately before using the [S3 deploy script](../eg-browser/scripts/deploy.mjs). A missing or invalid configuration leaves online services off.
- [ ] On each host, check `config.json` and `version.json` in a fresh tab. Recheck the picker, sign-in and session reopening. Leave Firebase permissions unchanged until older tabs and the 2022 Browser have been accounted for.
- [ ] If necessary, restore the previous build and its matching configuration. Keep the original account pool, storage and catalog available. Sessions using site-only assemblies need their definitions to reopen. Follow the [backend rollback guide](../backend/README.md#rollback-and-retirement) for service changes.

## Official sites

Both sites use one production API and one account pool. Use a separate stack for staging. Keep the two official origins in `AllowedOrigins` and their exact HTTPS `/browser/` URLs in `BrowserCallbackUrls`. Use the SAM [test inbox](../backend/README.md#optional-account-setup) for initial verification before opening registration. The site configuration contains public endpoint identifiers only. Keep Google and TinyURL off unless their respective services are configured.

| Host | Sign-in across reloads | Publication |
| --- | --- | --- |
| `epigenomegateway.org` | Set `SessionOrigin` to this HTTPS origin and `accounts.persistSignIn` to `true` after testing CloudFront. | Use the S3 procedure below. |
| `epigenomegateway.wustl.edu` | Keep the AWS mirror as the primary cookie origin. Set `AdditionalSessionOrigin` to the WashU HTTPS origin on a stack with [second-site support](https://github.com/twlab/eg3/pull/184). Enable `accounts.persistSignIn` here only after validating the WashU proxy. | Transfer the build to a private staging directory over SSH. Verify checksums, then publish assets and the host-specific configuration before replacing `index.html` and finally `version.json`. |

The AWS mirror redirects HTTP to HTTPS for `/browser` and `/browser/*`. Only `/auth/session`, `/auth/refresh` and `/auth/logout` go to the regional API Gateway origin over HTTPS. Use [CachingDisabled](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-cache-policies.html#managed-cache-policies-caching-disabled) and an [origin request policy](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/controlling-origin-requests.html) allowing `Origin`, `Content-Type`, `Sec-Fetch-Site`, only the `__Host-eg3-refresh` cookie and no query parameters. Leave the viewer Host header out. Only POST routes exist on the API. Check that cross-site refresh fails, a valid same-origin refresh rotates the cookie, and logout clears it. The sites share an account pool but each has its own host-only cookie.

WashU terminates HTTPS at HAProxy. The three exact sign-in paths must pass through to API Gateway over verified TLS. Keep the original site Origin, deny other origins and HTTP, and pass only the refresh cookie. Strip the refresh cookie from requests forwarded to Apache and legacy services. Check the server-supplied certificate chain using a clean client. Keep the existing legacy routes when changing the HTTPS listener. Follow the [sign-in checks and rollback instructions](../backend/README.md#optional-sign-in-across-reloads) on each host.

Short links are a separate opt-in. Configure [TinyURL in Secrets Manager](../backend/README.md#deploy-a-staging-stack) and pass only the secret ARN to the stack. Verify a public view and short-link redirect for each origin before enabling `features.tinyUrl` on that site. The QR code reuses the shortened link for the same view.

### Publish the AWS mirror

1. Back up the current S3 objects, configuration and CloudFront settings outside the public site. Build in a clean checkout with `yarn workspace eg-next build`. Check the release has no credentials or local overrides.
2. Publish and verify the mirror's `/browser/config.json` separately. Give it a revalidation policy and invalidate that path if cached. Keep the legacy access deadline fixed across routine deployments.
3. Run `yarn workspace eg-next deploy` with the production AWS profile. It checks the CloudFront alias, origin and configuration object, uploads assets, publishes the page and version in order, then requests invalidation for `/browser` and `/browser/*`. It preserves existing chunks so open tabs can finish loading.
4. Wait for invalidation to complete and verify the public page, build ID, configuration, guest and signed-in sessions. On rollback, restore the matching configuration, page and version from the backup and invalidate the same paths. If the previous build had no configuration file, check that it ignores the new settings before leaving them in place. Keep the production stack available for sessions created since the switch.
