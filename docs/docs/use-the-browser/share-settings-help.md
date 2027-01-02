---
sidebar_position: 6
---

# Share, Settings and Help

Open **Settings**, **Share** or **Help** from the top bar. On small screens, open **Menu** first.

Select **Keep open** in the title bar to leave a panel open while you browse. Opening another menu resets this choice. Drag the bottom-right corner to resize the panel. Press **Esc** or click **×** to close it. Clicking outside also closes an unpinned panel.

## Share

To share your current view, open **Share → URL** and click **Copy** beside **Full link**. The [`?blob=` link](../url-params.md#blob) stores the genome ID, region, track URLs and display settings in the URL itself. You can copy it without saving a file or session on a server or contacting TinyURL.

The full link opens an independent copy of the current view. Later edits do not change that link. To keep a file on disk, [download a session](manage-sessions.md#download-a-session-file). To let collaborators update a shared view for 90 days, use [**Save online**](manage-sessions.md#save-online) in the session panel where available. Signed-in users can give collaborators [view or edit access](manage-sessions.md#share-or-revoke-access) to an online session. The Browser leaves guest and account sharing links out of requests to TinyURL.

:::caution
Anyone with the link can see the view and its track URLs. The Browser host also receives the URL when someone opens it. Check for private addresses or access tokens before sharing. Where available, **Create TinyURL** and **Create QR code** send the full link through the site's link service to TinyURL. Use these options only for public data.
:::

### Check which tracks will travel with the view {#track-preview}

Open **Share** and expand **Track preview**. The same list applies to **URL**, **Embed** and **QR Code**. Opening the preview does not upload data, check remote servers or create a short link.

![Track preview includes five tracks and omits Local peaks.bb because it uses a local file.](./img/share-track-preview.png)

- **Included** means the view contains the track settings and any source URL. Recipients still need permission to read the data. A generic label such as *Track 3* can replace an address in the preview. The URL is still in the link.
- **Omitted** means the track depends on a local file, even if it is disconnected. A group with a local component is omitted as a whole. To let a colleague recreate those tracks, send the original files and indexes separately through an appropriate channel.

The counts cover the tracks in the main browser. A separate note describes any [pangenome comparison](#share-a-graph-comparison). Review highlights, region sets and track URLs before sending the view.

### Check access to track files {#check-access}

In **Share → Track preview**, click **Check access** to test the remote files behind the included tracks. You can also do this in **Track preview for next save** before saving a guest or account session. The check is optional. It never creates a link, saves a session or changes which tracks are included.

Only check sources you trust. When you click, your browser contacts each eligible file host directly and requests the first byte without cookies or a referrer. An index counts as a separate file. If several tracks use the same file, the browser checks it once. For more than 50 files, choose **Check next** to continue in batches. **Cancel check** stops the current batch.

![Example with simulated errors. H3K27ac is reachable, the Gene models index is missing and the ATAC-seq request failed.](./img/share-track-access.png)

Choose **Show issues** to find affected tracks. The message identifies the **Data**, coordinate **Index** or gene **Name index** that needs attention.

- **File not found (HTTP 404)** — Check the path and capitalization. For example, if the data file is `peaks.bed.gz`, the browser looks for `peaks.bed.gz.tbi` unless you supplied a different index URL.
- **Access denied (HTTP 403)** — Check whether the host allows anonymous reads and whether your collaborators have the access they need.
- **Possible CORS or network error** — Try the connection again and check the host's [CORS and byte-range settings](../tracks/file-tracks.md#configure-your-web-server-to-enable-cors) for both data and index files. A network failure can look like a CORS block.
- **Server ignored the byte range** — Use a direct file URL on a host that supports partial downloads. If the address redirects, use the final URL.

After fixing a problem, choose **Check again**. **Reachable** means this browser could read a sample. It does not verify file contents, confirm that an index matches the data or guarantee access on another network. A ruler or service-backed track can show **Included** with no file to check.

**Check URL manually** means at least one address was skipped. The check accepts direct HTTPS file addresses on standard ports and skips credentials, query strings, fragments and local addresses such as `localhost`. **Skipped URLs can still appear in a shared link or saved session.** Review them for sensitive information before sharing.

### Share a graph comparison

To include both the regular browser tracks and a [built-in graph comparison](./manage-sessions.md#save-a-pangenome-comparison), keep the graph open and choose **Share → URL**. The full link includes the selected haplotypes, built-in overlays and pinned site. Custom haplotype signals stay out of this link.

When eligible sources are open, choose **Share → URL → Choose pangenome sources** to make a separate full link. Select the graph with its path index or public HPRC signal tracks to include. Anyone with the link can read those URLs. Recipients can review and skip these sources. This option does not send them to TinyURL.

For the graph alone, start from [**Pangenome → Share view**](./apps.md#share-a-pangenome-view) and leave **Include browser tracks** off. The link opens the comparison with the default genome tracks.

### Share a custom genome

To use a view link, recipients need the same custom assembly installed. If they need the assembly too, choose how to send it. Both options create a ZIP on your device without uploading files. Neither includes remote tracks.

![Share offers a project ZIP, a web hosting export and a link to the current view](./img/share-custom-genome.png)

- **Share → [Save project ZIP](./pick-genome.md#genome-project)** appears when a searchable local gene track is connected. Choose gene tracks and optionally include the local FASTA. Send the intact ZIP for your colleague to open with **Add custom genome → Open project**.
- **Share → [Export for web hosting](../genomehub.md#export-from-browser)** prepares a GenomeHub. Extract the ZIP and publish the files on your HTTPS site. Use **Copy Browser link** to send a [`?genomeUrl=` link](../url-params.md#genomeurl) that lets readers review and open the hosted assembly.

### URL

![The Share panel with Create TinyURL, Copy beside Full link, and an email option](./img/share-settings-help-share-url.png)

To shorten a public link, click **Create TinyURL**. When the short link appears, click **Copy** beside it. If shortening fails, you can still copy the full link. The button appears only on sites with a [TinyURL proxy](../installation.md#optional-tinyurl-proxy) enabled and stays hidden on localhost and private network addresses.

To email the view, select **Email the current browser view**. Your email application opens a new message with the link. Email and embed code use the full link until you create a short link for this view.

If you change regions or tracks while **Share** is open, the full link updates automatically. A short link you already sent still opens the earlier view. Click **Create TinyURL** again to shorten the new view.

### Embed

Open **Embed**, click **Copy embed code** and paste the `iframe` into your web page. See [Installation](../installation.md) for other ways to embed the Browser.

![The Embed tab with the iframe and Copy embed code button](./img/share-settings-help-share-embed.png)

### QR Code

For a public view, choose **Share → QR Code → Create QR code**. The Browser shortens the link with TinyURL and displays a code you can scan with a phone. If you already created a TinyURL for this view in **URL**, its code appears immediately. Both tabs use the same short link.

![Create a QR code from a short link for a public view](./img/share-settings-help-qr.png)

Changing the region or tracks clears the code. Create a new one to share the updated view. If shortening is unavailable or fails, you can still copy the full link from **URL**.

## Go Live

On sites that offer **Apps → Go Live**, you can let people follow as you pan, zoom or highlight a region. Guests and signed-in users can both present. No account is required to follow. Anyone with the viewer link can see the shared view and pass the link on.

### Present a view

1. Open a built-in genome or one from the [site catalog](../installation.md#optional-genome-catalog), exit Region Set View and choose **Apps → Go Live**.
2. Under **Tracks to share**, select at least one track. Review every checked name, label, file URL and index URL. Share only public data. Each viewer’s browser loads the files directly from their hosts.
3. Click **Start presentation**, then **Copy link**. Send that link to your audience. Closing the Apps panel keeps the presentation running.
4. To change the selection, reopen **Apps → Go Live**, review the list and click **Update shared tracks**. New tracks and tracks with changed labels or URLs need your approval before viewers see them.
5. Click **End presentation** in the top bar before signing out, reloading or closing the tab. If the request fails, check your connection and click **Retry end**.

![Choose which tracks to present in Go Live](./img/live-presenter.png)

Viewers see the region, visible highlights without their text tags, and supported settings such as track order, color and vertical flips. Local files, combined tracks and URLs containing credentials, query strings or fragments are excluded. Switching sessions pauses updates. Return to the original session and account to resume.

**Keep the presenter tab open.** As a guest, only that tab can update or end your presentation. Reloading loses those controls. Signing in pauses a guest presentation. You can still end it from the same tab.

**One link works for up to four hours.** The presenter tab checks in automatically every five minutes while the view stays still. You can explain one locus or take a break without moving the view. Keep your computer awake and connected during a workshop.

If the service goes 30 minutes without a presenter update or check-in, it closes the presentation. Viewer activity cannot keep it open. Start a new presentation and share the new link if the old one expires. Use **End presentation** to revoke the link immediately. Viewers can keep any information they already received.

### Follow a presentation

![A read-only follower with Pause and Leave controls](./img/live-follower.png)

Open the link to follow in a separate view. Click **Pause** to explore on your own. Clicking or dragging in the tracks also pauses updates. **Resume** discards local changes and catches up with the presenter. **Leave** returns to the Browser. Your actions leave the presenter’s view and your saved sessions unchanged. To rejoin after leaving or reloading, open the original link again.

### Collaborate on tracks

Use **Collaboration** when you want colleagues to add or change tracks together. The host and editors need separate accounts on the same site. Everyone else can follow without signing in. Use **Presentation** for a demonstration with read-only followers.

#### Host a collaboration

1. Sign in, open a built-in genome or one from the site catalog and choose **Apps → Go Live → Collaboration**.
2. Review the selected tracks and their URLs. Choose **Start collaboration** to open a temporary workspace. Your other tracks and original session stay separate.
3. Click **Copy viewer link** and send it to your group. Only share public data. Anyone with the link can see the shared tracks and load their files.
4. Open **People** to review requests. Check the eight-character code with the person directly before clicking **Approve**. They choose their own display name, so a name alone cannot confirm their identity. You can **Decline** a request or **Revoke** editing at any time.

![The host compares a request code before approving an editor](./img/collaboration-people.png)

Up to 12 people can be pending or approved at once, in addition to the host. Only the host changes the shared genomic location. Pan, zoom or enter a coordinate in **Shared region** and click **Go**.

#### Join and edit

Open the viewer link and choose **Request to edit**. Sign in, enter a display name and click **Send request**. Tell the host the request code shown in this window. Never share your email sign-in code. Once approved, you enter the shared workspace automatically.

![An editor adjusts the color, height, flip and display mode of a bigWig track](./img/collaboration-settings.png)

Use **Shared tracks** for changes the group should see.

- **Add track** accepts public HTTPS files in bigWig, BED, bedGraph, bigBed, VCF and BAM formats. Include an index URL when needed. The file host must [allow cross-origin requests](../tracks/file-tracks.md#configure-your-web-server-to-enable-cors). URLs with a query string, fragment or embedded credentials are excluded.
- Choose a track name to change its label, color, height, flip or available display mode. Click **Apply changes**. The arrows move a track. Confirm **Remove track** to remove it from the shared list.
- If someone changes the same setting first, choose **Load latest settings** and review their change before trying again. Changes to different settings can be combined.

Right-click settings in the browser are local and can reset when a shared track changes. Editors can explore another region privately and click **Follow host** to catch up. **Leave editing** returns you to the viewer. A revoked editor can still follow with the link.

#### Keep a copy and finish

**Save to My Sessions** creates a new private copy of the shared tracks and the host’s current region. It leaves your original session unchanged. Save before the host clicks **End collaboration**. Ending closes the room for everyone and revokes its link. Keep the host tab open and connected. The same four-hour maximum and 30-minute disconnect timeout apply.

## Settings

![Settings for the navigator, tool bar, legend width and dark mode](./img/share-settings-help-settings.png)

- **Genome navigator** shows or hides the chromosome overview below the top bar.
- **Toolbar** shows or hides the [tools above the tracks](browsing-ui.md#tool-bar), including zoom, pan, undo and redo.
- **Track label width** sets the width of the track labels in pixels. The default is 120. For long names, enter a larger number and press **Enter** or click the arrow in the box. In a narrow view, the labels shrink to leave room for data. They return to your preferred width when the pane is wide enough.
- **Dark mode** switches the Browser to the dark theme.

Reloading the page turns **Genome navigator** and **Toolbar** back on.

## Analytics cookies

On the WashU site, a bar below the Browser asks whether to allow Google Analytics cookies. You can keep browsing while you decide. **Accept** loads Google Analytics. **Decline** keeps it off. Both choices are saved in this browser. The Browser skips this prompt and the WashU analytics script on mirrors and in embedded components.

## Dark theme

You can also switch themes with the sun or moon switch next to **Help**. The same switch is on the start page.

![The hg38 genome in the dark theme](./img/share-settings-help-dark.png)

## Help

Expand **Keyboard shortcuts** to see the [keys for browsing and working with tracks](browsing-ui.md#keyboard-shortcuts).

![The Help panel with Keyboard shortcuts and support links](./img/share-settings-help-help.png)

- **Documentation** opens this guide. **GitHub Repository** opens the Browser source code.
- **2nd Gen Browser** opens the 2022 Browser. **1st Gen Browser** links to the source code of the retired first version.
- **Discord Server** and **Google Groups** are places to ask questions. **YouTube Channel** has video tutorials. See also [Contact](../contact.md).

## New version notice

The Browser checks every few minutes, and whenever you come back to its browser tab, whether a newer version has been published. If so, a dark bar at the bottom of the window says **A new version of the browser is available.** For a [guest session](manage-sessions.md#save-online), click **Copy session link** and keep the link before reloading. Click **Refresh** to reload the page with the new version, or **×** to dismiss the message and keep working.
