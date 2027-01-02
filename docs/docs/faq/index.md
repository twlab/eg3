---
sidebar_position: 9
---

# FAQ

## Where did my session go?

- **I just closed the tab.** Return to the same site in the same browser profile. Choose **Previous sessions** on the genome picker, or **My sessions → On this device** if signed in.
- **I saved online.** Reopen your guest link or sign in and choose **My sessions → Online**. Changes you made after the last online save are in your local copy. [Check when online sessions expire](../use-the-browser/manage-sessions.md#session-limits-and-expiration).
- **I clicked Download.** Look in your browser’s download history for the file. Open the Browser and choose **Load a session**. Use **Import by file** for session JSON or **Restore ZIP** for a session backup. Changes to the reopened copy stay in your browser until you download again.

Clearing site data can remove local sessions and remembered files. It leaves downloaded files and online sessions intact. See [Where is my session?](../use-the-browser/manage-sessions.md#where-is-my-session).

## A new version of the browser is available

The Browser checks for a new version every five minutes, and each time you come back to its tab.
When one has been published, a message appears at the bottom of the page:
**A new version of the browser is available.** Click **Refresh** to load it, or **×** to keep working
and refresh later. The last locally saved view reopens. If you see a storage warning, [back up your work before refreshing](../use-the-browser/manage-sessions.md#when-storage-is-nearly-full). For a [guest session](../use-the-browser/manage-sessions.md#save-online), use
**Copy session link** before refreshing and keep the link to reopen the shared version.

If you still see an old version after refreshing, your web browser may have cached the old
JavaScript code. Do a hard reload: in Chrome, open *Developer Tools*, then click and hold the
reload button and choose **Hard Reload** (or **Empty Cache and Hard Reload**).

## Gene search still shows an older annotation

Open **Regions**, select the affected refBed tab and choose **Reload index**. If the track drawing also needs updating, right-click the track and choose **Reload track**. See [Refresh files at the same URLs](../tracks/searchable-refbed.md#refresh) for the difference and what to check on the server.

## Data fetch failed

When a track file cannot be read, click **Retry** or right-click the track and choose
**Reload track** to request fresh data and its index.

![A track whose file could not be read](./img/faq-data-fetch-failed.png)

**Possible CORS or network error** means the Browser could not read a response. Click
[**CORS setup**](../tracks/file-tracks.md#configure-your-web-server-to-enable-cors) in the track
to see server instructions. A network outage can produce the same message. If you see
**File not found (HTTP 404)**, check the file and index paths first.

The Browser requests files directly from the URLs you provide. Check that both the track and
its index are accessible. A file can open in a new tab but still fail in the Browser if its server
does not allow another site to read it. Ask the host to [enable CORS and byte-range requests](../tracks/file-tracks.md#configure-your-web-server-to-enable-cors)
for both files, or use [local tracks](../tracks/local-tracks.md) if you have the files on your computer.

## Use HTTP or HTTPS

The Browser is served over HTTPS
([https://epigenomegateway.wustl.edu/browser/](https://epigenomegateway.wustl.edu/browser/)), and a
web page served over HTTPS is not allowed by your web browser to read files from a plain `http://`
address. Host your track files on an HTTPS server.

## Do I need Firebase to run my own copy?

No. With the default `config.json`, the Browser saves sessions locally. You can switch sessions,
download and load JSON files, and share full links. The [optional API](../installation.md#online-sessions)
supports 90-day guest sessions and [optional accounts](../installation.md#optional-accounts) for private sessions. If you already use Firebase for remote session
bundles, [enable it explicitly when upgrading](../installation.md#existing-firebase-deployments).

## Local track security

Local track function is perfect for viewing protected or private data, since there is no data
transfer on the web: the files stay on your computer and are read by your web browser. See
[Local tracks](../tracks/local-tracks.md). More discussions about this please check
[here](https://github.com/lidaof/eg-react/issues/114).

## What's the difference between the `hub` and `sessionFile` URL parameters?

Both browser links with `hub` or `sessionFile` can be shared with others or be used for publication
purposes.

- A `hub` link names a genome and a [datahub](../datahub/datahub.md): a list of tracks. The page
  opens with the genome's default tracks plus the hub tracks marked `showOnHubLoad`, at the region
  given by `position`. A datahub is simple to write by hand.
- A `sessionFile` link loads a [session JSON file](../use-the-browser/manage-sessions.md#download-a-session-file) that you have put on a web server. It restores the saved genome, region, track settings, highlights and region sets. Downloading the JSON alone leaves it on your computer.

So a `sessionFile` link contains more information than a `hub` link. See
[URL parameters](../url-params.md) for both, and
[Publish with the browser](../contact.md) for advice on links in publications.
