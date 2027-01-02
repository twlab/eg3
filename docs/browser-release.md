# Release the Full browser to the two official sites

This is a maintainer command for the AWS mirror and WashU. For an independent mirror, follow [Run your own copy](docs/installation.md#build-and-deploy). The command leaves site settings, the catalog, accounts, sessions, npm and the guide alone. Merging a PR never starts a browser rollout.

## Prepare locally

Use a clean checkout of the reviewed `twlab/eg3` commit, Node 22, Yarn Classic and Chrome on macOS or Linux. Set `CHROME_PATH` if needed. Run from the repository root.

```sh
yarn install --frozen-lockfile
yarn release:browser status
yarn release:browser prepare
```

`status` reads the two public sites without credentials. `prepare` builds Full once, runs the toolbar and panel checks in Chrome, verifies the archive against the tested files, and records the commit, SHA-256 and ZIP privately under `~/.eg3-releases/BUILD_ID/`. It does not connect to production. Use the printed 13-digit build ID for every subsequent command. A release number such as 64.9.0 can correspond to several builds.

Complete the [preview checks](release-checklist.md#check-the-preview) on a copy of this build. Keep a tab open on the previous release for the refresh check.

## Publish after approval

Use one operator at a time. Allow room for a complete backup on the workstation and in the WashU account's home directory. Before starting, check the following.

- GitHub CLI can read `twlab/eg3` and its Actions runs. Publishing requires a clean checkout of the prepared commit, still at the tip of `main` with successful push CI.
- AWS CLI v2 has access to the production profile, S3 list/read/write under `epigenomegateway.org/browser/` and CloudFront configuration reads and invalidations. Use a version supporting conditional `put-object` and `sync --checksum-mode`. No delete permission is needed.
- Use the campus network or connect to the WashU VPN off campus. Check that the SSH host key is already trusted. Check the account with `ssh -G epigenomegateway.wustl.edu | grep "^user "`. If needed, set `export EG3_WASHU_USER=your_login` with your SSH username only. Use the same account for recovery. The publishing account needs access to the browser web directory and Python 3 on the server. Run interactively. OpenSSH handles any password prompt directly and reuses a private connection during the transfer. Password entry shows no characters. Press Return once. No release credentials are stored in GitHub.

Replace `BUILD_ID` with the number from preparation. **The first command changes both live sites** and can trigger refresh notices. The second repeats the public checks without writing to either site.

```sh
yarn release:browser publish --confirm BUILD_ID
yarn release:browser verify BUILD_ID
```

1. The tool checks the pinned ZIP, reads the previous public page, version, entry script and configuration, and backs up the AWS site. It checks the CloudFront origin and guards writes against concurrent object changes.
2. It publishes assets, then the page, then the version file that triggers the refresh notice. It waits for CloudFront invalidation and compares the public landing page, all packaged files, the previous entry script and the host's unchanged configuration with their expected hashes.
3. Only after AWS passes does it stage the same package privately on WashU, make a verified backup and repeat the switch and checks. Neither host drops previous assets or writes `config.json`.
4. Open both sites in fresh tabs. Check hg38, public tracks, a linked 3D view, session restoration and sign-in. Refresh the previously open tab using its update prompt and check the region and tracks. Public file checks alone cannot confirm interactive behavior.

## GitHub release

Use one [GitHub Release](https://github.com/twlab/eg3/releases) per published Browser version, starting with v64.9.0. The npm package and catalog have separate schedules. This step uses the maintainer’s GitHub CLI login.

1. Keep the Full archive from preparation. Build and test Basic in the **same clean checkout of the merged commit**. If you already ran these steps on this commit, reuse the tested files. Record the build ID in each `version.json`. Every rebuild gets a new ID.

   ```sh
   yarn package:basic
   node scripts/check-basic.mjs
   node scripts/verify-browser.mjs --basic
   cat eg-browser/dist/version.json
   cat eg-browser/dist-basic/version.json
   ```

2. After both live sites pass, substitute the recorded IDs below. Check that the proposed version has no existing [tag](https://github.com/twlab/eg3/tags), draft or published release.

   ```sh
   yarn release:browser verify FULL_BUILD_ID
   yarn release:github FULL_BUILD_ID BASIC_BUILD_ID
   ```

   The second command works offline. It checks the commit, both deployment receipts, build IDs, files and checksums. It saves the current section of [Version.md](../Version.md) with download instructions to `dist/vVERSION-notes.md` and prints a draft command. Keep the private release folder, site settings and backups out of GitHub.

3. Read the notes and run the printed `gh release create` command. It targets the verified commit and lists four files explicitly. Review the draft on GitHub. Check its version, commit and the two ZIPs with their matching checksums. Leave the draft unpublished if anything differs.
4. Publish the draft as **Latest**. Check that the tag points to the deployed commit. Download all four assets from the [latest release](https://github.com/twlab/eg3/releases/latest) to an empty directory and compare them with the tested files. Run `shasum -a 256 -c *.sha256` there. The two source archives GitHub adds are separate from the ready-to-serve builds.

## Recover or resume

**Local sessions and rollback.** Starting with the first build after v65.1.0, the browser reads older local sessions from the shared library and writes new or edited sessions under individual keys. Test an upgrade with two different sessions open, then edit and reload each one. Confirm both positions and the entries in **Switch Session**. Ask users to refresh all older tabs when upgrading.

Rolling the site back to v65.1.0 or earlier leaves the new records on the device. Those older builds cannot display them. Users who need to work in an older build can [download the session JSON](docs/use-the-browser/manage-sessions.md#download-a-session-file) before switching. Keep site data intact so a newer build can read the records again.

- **Login or staging failed.** Fix the connection or permissions and repeat the same publish command. An already verified site is checked again and skipped. A failure on WashU leaves the verified AWS site in place.
- **A switch or public check failed.** The tool stops, attempts to restore just the affected host and verifies its previous landing page, version, entry script and settings. It leaves new assets available to tabs opened during the attempt. Check the reported status before retrying. If the verification network is down, recovery may have succeeded without being confirmed.
- **Interrupted command or failed recovery.** Run `status` and inspect the site and local receipt. If `~/.eg3-releases/active` remains, check the recorded process ID and confirm the previous command has ended before moving that stale lock aside. Use the rollback command for the affected host, then rerun the same publish command after resolving the cause. If a newer build or an unrelated edit conflicts with the restore, stop and inspect the files instead of forcing an overwrite.

To undo a release, use the ID of the build **being undone**. Choose one line per affected host. Rollback can run without GitHub or a rebuild.

```sh
yarn release:browser rollback washu --confirm BUILD_ID
yarn release:browser rollback aws --confirm BUILD_ID
```

Keep the private release folder, including the per-host receipts and AWS backup, throughout the rollback window. WashU also needs the matching `~/eg3-release-ID/before/` on the server, where `ID` is the transaction ID in `washu.json`. Retire old private copies manually when no longer needed. Never put backups or site settings in the repository or a public web directory.

Run `node --test scripts/release/*.test.mjs` to exercise the workflow offline with temporary files and simulated hosts. CI runs these tests without production credentials.
